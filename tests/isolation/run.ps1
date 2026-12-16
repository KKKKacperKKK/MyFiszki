$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $false

function Invoke-Docker {
    $operation = $args[0]
    & docker --context desktop-linux @args
    if ($LASTEXITCODE -ne 0) { throw "Docker $operation failed ($LASTEXITCODE)" }
}

$endpoint = Invoke-Docker context inspect desktop-linux --format '{{.Endpoints.docker.Host}}'
if ($endpoint -cne 'npipe:////./pipe/dockerDesktopLinuxEngine') { throw 'Expected the local Docker Desktop Linux pipe' }
$platform = Invoke-Docker version --format '{{.Server.Os}}/{{.Server.Arch}}'
if ($platform -cne 'linux/amd64') { throw 'Expected desktop-linux / linux/amd64' }

$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '../..')).Path
$files = @(
    'package.json', 'package-lock.json',
    'server/collection.js', 'shared/collection.js', 'server/rewards.js', 'server/app.js', 'server/auth.js', 'server/blob-store.js', 'server/config.js',
    'server/data-transfer.js', 'server/db.js', 'server/display-name.js', 'server/errors.js', 'server/leitner.js',
    'server/sample-deck.js', 'server/serializers.js', 'server/statistics.js',
    'server/study-calendar.js', 'server/study-settings.js', 'server/uploads.js', 'server/validation.js',
    'server/routes/auth.js', 'server/routes/cards.js', 'server/routes/data.js',
    'server/routes/decks.js', 'server/routes/statistics.js', 'server/routes/study-settings.js',
    'shared/calendar-time.js', 'shared/card-import.js', 'shared/constants.js',
    'shared/data-transfer.js', 'shared/study-settings.js',
    'client/src/lib/dialogue.js', 'tests/collection.test.js', 'tests/collection-fixture.mjs', 'client/src/lib/practice.js', 'tests/practice.test.js', 'client/src/lib/speech.js', 'client/src/lib/utils.js',
    'tests/leitner.test.js', 'tests/blob-store.test.js', 'tests/speech.test.js',
    'tests/study-calendar.test.js', 'tests/calendar-time.test.js', 'tests/study-settings.test.js',
    'tests/statistics.test.js', 'tests/card-import.test.js', 'tests/card-search.test.js',
    'tests/data-transfer.test.js',
    'tests/rewards-api.test.js', 'tests/api.test.js', 'tests/study-api.test.js', 'tests/study-settings-api.test.js',
    'tests/statistics-api.test.js', 'tests/card-import-api.test.js',
    'tests/isolation/Dockerfile', 'tests/isolation/start.sh', 'tests/isolation/loopback.nft',
    'sql/schema-v2.sql', 'tests/isolation/run.js', 'tests/isolation/fixture.js', 'tests/isolation/harness.js', 'tests/isolation/schema.sql',
    'tests/isolation/sample-images-data.js'
)
$runId = [guid]::NewGuid().ToString('N')
$tempParent = [IO.Path]::TrimEndingDirectorySeparator((Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).Path)
$stage = Join-Path $tempParent "myfiszki-$runId"
$context = Join-Path $stage 'context'
$clientConfig = Join-Path $stage 'docker-client'
$tag = "myfiszki-test:$runId"

function Invoke-IsolatedRun($phase) {
    $rules = @(
        'create', '--platform=linux/amd64', '--pull=never', '--network=none', '--read-only',
        '--tmpfs=/scratch:rw,noexec,nosuid,nodev,size=64m,mode=1777',
        '--security-opt=no-new-privileges:true', '--cap-drop=ALL',
        '--cap-add=NET_ADMIN', '--cap-add=SETUID', '--cap-add=SETGID', '--cap-add=SETPCAP',
        '--user=0:0', '--hostname=myfiszki-test', '--ipc=none', '--cgroupns=private', '--init=false',
        '--memory=512m', '--memory-swap=512m', '--cpus=1', '--pids-limit=64',
        '--ulimit=nofile=512:512', '--restart=no', '--stop-timeout=3',
        '--log-driver=local', '--log-opt=max-size=1m', '--log-opt=max-file=1', '--log-opt=compress=false'
    )
    $id = Invoke-Docker @rules $tag $phase
    try {
        $inspection = (Invoke-Docker inspect $id | ConvertFrom-Json)[0]
        $hostConfig = $inspection.HostConfig
        $expectedEnv = @{
            PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin'
            NODE_VERSION = '24.24.0'
        }
        foreach ($entry in $inspection.Config.Env) {
            $key, $value = $entry -csplit '=', 2
            if ($key -ceq 'YARN_VERSION' -and $value -cmatch '^\d+\.\d+\.\d+$') { continue }
            if ($key -cnotin $expectedEnv.Keys -or $value -cne $expectedEnv[$key]) {
                throw 'Unexpected container environment'
            }
        }
        $scratch = 'rw,noexec,nosuid,nodev,size=64m,mode=1777'
        $violations = @(
            if ($hostConfig.NetworkMode -cne 'none') { 'network' }
            if (-not $hostConfig.ReadonlyRootfs) { 'rootfs' }
            if ($hostConfig.Privileged -or $hostConfig.PidMode -or $hostConfig.IpcMode -cne 'none') { 'namespaces' }
            if ($hostConfig.Binds -or @($inspection.Mounts | Where-Object Type -ne 'tmpfs').Count) { 'mounts' }
            if ($hostConfig.PublishAllPorts -or @($hostConfig.PortBindings.PSObject.Properties | Where-Object Name).Count) { 'ports' }
            if (@($hostConfig.Tmpfs.PSObject.Properties).Count -ne 1 -or $hostConfig.Tmpfs.'/scratch' -cne $scratch) { 'tmpfs' }
            if (Compare-Object @($hostConfig.SecurityOpt) @('no-new-privileges:true')) { 'security options' }
            if (Compare-Object @($hostConfig.CapDrop) @('ALL')) { 'cap-drop' }
            $caps = @($hostConfig.CapAdd | ForEach-Object { $_ -creplace '^CAP_', '' })
            if (Compare-Object $caps @('NET_ADMIN','SETUID','SETGID','SETPCAP')) { 'cap-add' }
        )
        if ($violations) {
            throw "Unexpected Docker isolation settings: $($violations -join ', ')"
        }
        Write-Output 'ISO-002/012 Docker inspect OK'
        Invoke-Docker start --attach $id
        if ((Invoke-Docker inspect --format '{{.State.ExitCode}}' $id) -cne '0') {
            throw "Isolation run failed ($phase)"
        }
    } finally {
        Invoke-Docker rm --force $id | Out-Null
        if (Invoke-Docker ps -aq --filter "id=$id") { throw 'Container cleanup failed' }
    }
}

try {
    New-Item -ItemType Directory -Path $context, $clientConfig | Out-Null
    $dockerCli = (Get-Command docker -CommandType Application | Select-Object -First 1).Source
    $plugins = Join-Path (Split-Path (Split-Path $dockerCli)) 'cli-plugins'
    # An explicit anonymous entry also prevents auto-detection of a credential helper.
    $cleanConfig = @{ auths = @{ 'https://index.docker.io/v1/' = @{} } }
    if (Test-Path -LiteralPath (Join-Path $plugins 'docker-buildx.exe') -PathType Leaf) {
        $cleanConfig.cliPluginsExtraDirs = @($plugins)
    }
    Set-Content -LiteralPath (Join-Path $clientConfig 'config.json') -Value (ConvertTo-Json -InputObject $cleanConfig -Compress) -Encoding utf8
    if (Compare-Object @($files | Sort-Object -Unique) $files) { throw 'Duplicate context paths' }
    foreach ($file in $files) {
        $source = Join-Path $repo $file
        $item = Get-Item -LiteralPath $source
        $cursor = $item
        while ($cursor -and $cursor.FullName -ne $repo) {
            if ($cursor.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Linked build input: $file" }
            $cursor = if ($cursor -is [IO.FileInfo]) { $cursor.Directory } else { $cursor.Parent }
        }
        if (-not $cursor -or $item.PSIsContainer) { throw "Invalid build input: $file" }
        $target = Join-Path $context $file
        [IO.Directory]::CreateDirectory((Split-Path -Parent $target)) | Out-Null
        if ($file -ceq 'tests/isolation/start.sh') {
            [IO.File]::WriteAllText($target, [IO.File]::ReadAllText($source).Replace("`r`n", "`n"))
        } else {
            Copy-Item -LiteralPath $source -Destination $target
        }
    }
    $actual = Get-ChildItem -LiteralPath $context -Force -File -Recurse | ForEach-Object {
        [IO.Path]::GetRelativePath($context, $_.FullName).Replace('\', '/')
    }
    if (Compare-Object $files $actual -CaseSensitive) { throw 'Unexpected build context content' }
    $lock = Get-Content -LiteralPath (Join-Path $context 'package-lock.json') -Raw | ConvertFrom-Json -AsHashtable
    foreach ($package in $lock.packages.Values) {
        if ($package.resolved -and $package.resolved -cnotmatch '^https://registry\.npmjs\.org/') {
            throw 'Unexpected npm artifact source'
        }
    }
    Write-Output "ISO-013 build allowlist OK ($($files.Count) files)"

    # A clean CLI config prevents credential and automatic proxy forwarding from user config.
    # Use the verified local pipe because the clean config has no named contexts.
    $buildEnv = [System.Diagnostics.ProcessStartInfo]::new($dockerCli)
    $buildEnv.UseShellExecute = $false
    foreach ($key in @($buildEnv.Environment.Keys)) {
        if ($key -match '^(DOCKER_|BUILDX_|BUILDKIT_|HTTP_PROXY$|HTTPS_PROXY$|ALL_PROXY$|NO_PROXY$)') {
            $buildEnv.Environment.Remove($key) | Out-Null
        }
    }
    if ($cleanConfig.ContainsKey('cliPluginsExtraDirs')) { $buildEnv.Environment['DOCKER_BUILDKIT'] = '1' }
    foreach ($arg in @('--config', $clientConfig, '--host', $endpoint, 'build', '--platform=linux/amd64',
            '--tag', $tag, '--file', (Join-Path $context 'tests/isolation/Dockerfile'), $context)) {
        $buildEnv.ArgumentList.Add($arg)
    }
    $build = [System.Diagnostics.Process]::Start($buildEnv)
    try {
        $build.WaitForExit()
        if ($build.ExitCode -ne 0) { throw "Docker build failed ($($build.ExitCode))" }
    } finally {
        $build.Dispose()
    }
    if ((Invoke-Docker image inspect $tag --format '{{.Os}}/{{.Architecture}}') -cne 'linux/amd64') {
        throw 'Unexpected image platform'
    }
    Write-Output 'ISO-001 PASS desktop-linux / linux/amd64'
    Invoke-IsolatedRun gate
    if ((Split-Path -Parent (Resolve-Path -LiteralPath $stage).Path) -ne $tempParent) {
        throw 'Unexpected staging path'
    }
    Remove-Item -LiteralPath $stage -Recurse -Force
    if (Test-Path -LiteralPath $stage) { throw 'Build context cleanup failed' }
    Write-Output 'ISO-014 PASS gate exited and container and build context removed'
    Invoke-IsolatedRun baseline
} finally {
    if (Test-Path -LiteralPath $stage) {
        if ((Split-Path -Parent (Resolve-Path -LiteralPath $stage).Path) -ne $tempParent) {
            throw 'Unexpected staging path'
        }
        Remove-Item -LiteralPath $stage -Recurse -Force
    }
    if (Invoke-Docker image ls -q $tag) { Invoke-Docker image rm $tag | Out-Null }
}
