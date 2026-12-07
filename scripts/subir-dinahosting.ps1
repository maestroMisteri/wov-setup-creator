# Sube dist/static al subdominio de Dinahosting por FTP.
# Uso: powershell -ExecutionPolicy Bypass -File scripts\subir-dinahosting.ps1
# Antes de ejecutarlo, rellena los datos de la sección FTP del panel.
# La contraseña se pide al ejecutarlo y no se guarda en el archivo.

$ftpHost   = 'hl1153.dinaserver.com'        # p. ej. hl1153.dinaserver.com (panel > FTP)
$ftpUser   = 'maestromisteri'         # usuario FTP del panel
$remoteDir = 'www/wov-setup-creator'  # ruta dentro de la cuenta (la carpeta raíz del FTP)
$localDir  = Join-Path $PSScriptRoot '..\dist\static'

if ($ftpHost -like 'TU_*' -or $ftpUser -like 'TU_*') {
    Write-Host 'Rellena ftpHost y ftpUser en el script antes de ejecutarlo.' -ForegroundColor Yellow
    exit 1
}

$secure = Read-Host 'Contraseña FTP' -AsSecureString
$ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
$password = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)

$base = (Resolve-Path $localDir).Path
$files = Get-ChildItem -LiteralPath $base -Recurse -File -Force
$errors = 0
foreach ($file in $files) {
    $relative = $file.FullName.Substring($base.Length + 1).Replace('\', '/')
    $url = "ftp://$ftpHost/$remoteDir/$relative"
    & curl.exe --silent --show-error --ftp-create-dirs --user "${ftpUser}:${password}" -T $file.FullName $url
    if ($LASTEXITCODE -eq 0) {
        Write-Host "OK  $relative"
    } else {
        Write-Host "ERROR $relative (código $LASTEXITCODE)" -ForegroundColor Red
        $errors++
    }
}
$password = $null

if ($errors -eq 0) {
    Write-Host "Subida completa: $($files.Count) archivos." -ForegroundColor Green
} else {
    Write-Host "$errors archivo(s) con error." -ForegroundColor Red
    exit 1
}
