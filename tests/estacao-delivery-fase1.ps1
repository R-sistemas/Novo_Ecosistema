param([int]$Porta = 55648)

$ErrorActionPreference = 'Stop'
$checkout = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$gitDir = git -C $checkout rev-parse --path-format=absolute --git-common-dir
if ($LASTEXITCODE -ne 0) { throw 'Raiz Git indisponível' }
$projeto = Split-Path $gitDir
$historico = Join-Path $projeto '_arquivo_morto/painel-evidencia-historico'
$evidencia = Join-Path $historico 'vitrine-estacao-delivery/FASE1-BANCO'
$pg = Join-Path $projeto '_arquivo_morto/painel-ferramentas/postgresql-homologacao-17.12/pgsql/bin'
$run = Join-Path $evidencia ('pg-temporario-' + [guid]::NewGuid().ToString('N'))
$cluster = Join-Path $run 'cluster'
$cred = Join-Path $run 'pw'
$stdout = Join-Path $evidencia 'TESTES.txt'
$ledger = Join-Path $evidencia 'LEDGER-LOCAL.txt'
$utf8 = [Text.UTF8Encoding]::new($false)

foreach ($n in @('PGSERVICE','PGSERVICEFILE','PGHOSTADDR','PGOPTIONS','PGSSLCERT','PGSSLKEY')) {
  Remove-Item -LiteralPath "Env:$n" -ErrorAction SilentlyContinue
}
$env:PGCLIENTENCODING = 'UTF8'
$env:PGCONNECT_TIMEOUT = '4'
$env:PGSSLMODE = 'disable'
$env:PGPASSWORD = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
$argsSql = @('-X','-q','-v','ON_ERROR_STOP=1','-h','127.0.0.1','-p',"$Porta",'-U','ed_teste','-d','postgres')

function Log([string]$Linha) {
  [IO.File]::AppendAllText($stdout, $Linha + [Environment]::NewLine, $utf8)
  Write-Output $Linha
}
function Sql([string[]]$Parametros) {
  $resp = & (Join-Path $pg 'psql.exe') @argsSql @Parametros 2>&1
  $codigo = $LASTEXITCODE
  if ($resp) { Log ($resp -join [Environment]::NewLine) }
  if ($codigo -ne 0) { throw "SQL local falhou: $($Parametros[-1])" }
}

if (Get-NetTCPConnection -LocalPort $Porta -State Listen -ErrorAction SilentlyContinue) {
  throw "Porta local $Porta já ocupada"
}
New-Item -ItemType Directory -Path $run | Out-Null
[IO.File]::WriteAllText($stdout,'',$utf8)
[IO.File]::WriteAllText($ledger,'',$utf8)
try {
  [IO.File]::WriteAllText($cred,$env:PGPASSWORD+[Environment]::NewLine,$utf8)
  $init = & (Join-Path $pg 'initdb.exe') -D $cluster -U ed_teste -A scram-sha-256 --pwfile=$cred --no-locale --no-sync -E UTF8 2>&1
  if ($LASTEXITCODE -ne 0) { throw ($init -join ' ') }
  Remove-Item -LiteralPath $cred
  [IO.File]::AppendAllLines((Join-Path $cluster 'postgresql.conf'),
    [string[]]@("listen_addresses = '127.0.0.1'","port = $Porta","shared_buffers = '32MB'","max_connections = 12","fsync = off"),$utf8)
  $inicio = Start-Process -FilePath (Join-Path $pg 'pg_ctl.exe') -ArgumentList @(
    '-D',('"' + $cluster + '"'),'-l',('"' + (Join-Path $run 'servidor.log') + '"'),'-w','-t','40','start'
  ) -RedirectStandardOutput (Join-Path $run 'startup.txt') -RedirectStandardError (Join-Path $run 'startup-erro.txt') -PassThru -WindowStyle Hidden
  if (-not $inicio.WaitForExit(45000) -or $inicio.ExitCode -ne 0) {
    throw (Get-Content -LiteralPath (Join-Path $run 'startup-erro.txt') -Raw)
  }
  Sql @('-Atc','select version(),inet_server_addr(),inet_server_port();')
  Sql @('-f',(Join-Path $historico 'homologacao-local-stack/auth-fixture.sql'))
  $migrations = @(Get-ChildItem (Join-Path $checkout 'supabase/migrations') -Filter '*.sql' | Sort-Object Name)
  $base = @($migrations | Where-Object Name -lt '20261203103001')
  $ed = @($migrations | Where-Object Name -match '^2026120310300[1-9]_ed_')
  if ($ed.Count -ne 9) { throw "Migrations da ED encontradas: $($ed.Count)" }
  $arquivos = @{ base = $base; ed = $ed }
  $suite = Join-Path $PSScriptRoot 'estacao-delivery-fase1.sql'
  foreach ($fase in @('base','ed')) {
    $replay = Join-Path $run "$fase.sql"
    $linhas = foreach ($m in $arquivos[$fase]) {
      "\i '$($m.FullName.Replace('\','/'))'"
      "\echo APLICADA $fase $((Get-FileHash -LiteralPath $m.FullName).Hash.ToLowerInvariant()) $($m.Name)"
    }
    [IO.File]::WriteAllLines($replay,[string[]]$linhas,$utf8)
    try { Sql @('-f',$replay) } finally {
      Get-Content -LiteralPath $stdout -Encoding utf8 | Where-Object { $_ -like 'APLICADA *' } |
        Set-Content -LiteralPath $ledger -Encoding utf8
    }
    Sql @('-v',('fase_base=' + ($fase -eq 'base').ToString().ToLowerInvariant()),'-f',$suite)
  }
  $sessao = Join-Path $PSScriptRoot 'estacao-delivery-fase1-concorrencia.sql'
  $sessoes = foreach($papel in @('A','B')) {
    $argumentos = $argsSql + @('-At','-v',"sessao_$papel=true",'-f',('"' + $sessao + '"'))
    $saida = Join-Path $run "$papel.txt"
    $erros = Join-Path $run "$papel.err"
    Start-Process -FilePath (Join-Path $pg 'psql.exe') -ArgumentList $argumentos -PassThru -WindowStyle Hidden -RedirectStandardOutput $saida -RedirectStandardError $erros
  }
  foreach($p in $sessoes) {
    if (-not $p.WaitForExit(22000)) { throw 'Timeout nas duas sessões' }
    if ($p.ExitCode -ne 0) {
      throw ((Get-Content -LiteralPath (Join-Path $run 'A.err'),(Join-Path $run 'B.err')) -join ' ')
    }
  }
  foreach($papel in @('A','B')) { Log ((Get-Content -LiteralPath (Join-Path $run "$papel.txt") -Encoding utf8) -join ' ') }
  Log 'RESULTADO=SUCESSO'
} finally {
  if (Test-Path -LiteralPath (Join-Path $cluster 'postmaster.pid')) {
    $stop = & (Join-Path $pg 'pg_ctl.exe') -D $cluster -w -t 60 -m fast stop 2>&1
    if ($LASTEXITCODE -ne 0) { throw ($stop -join ' ') }
  }
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  $parent = (Resolve-Path -LiteralPath $evidencia).Path
  $resolved = (Resolve-Path -LiteralPath $run).Path
  if ((Split-Path $resolved) -eq $parent -and (Split-Path -Leaf $resolved) -match '^pg-temporario-[0-9a-f]{32}$') {
    Remove-Item -LiteralPath $resolved -Recurse -Force
  }
}
