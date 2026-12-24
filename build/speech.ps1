$ErrorActionPreference = 'Stop'
$base = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$ref = "${env:ProgramFiles(x86)}\Reference Assemblies\Microsoft\Framework\.NETFramework\v4.8\Facades"
# Windows.winmd references the 4.0.0.0 System.Runtime facade. Use the matching
# .NET Framework assembly when available, with the SDK reference as a fallback.
$runtime = "$env:WINDIR\Microsoft.NET\assembly\GAC_MSIL\System.Runtime\v4.0_4.0.0.0__b03f5f7f11d50a3a\System.Runtime.dll"
if (-not (Test-Path -LiteralPath $runtime -PathType Leaf)) { $runtime = "$ref\System.Runtime.dll" }
$winmd = Get-ChildItem -Path "${env:ProgramFiles(x86)}\Windows Kits\10\UnionMetadata\10.*\Windows.winmd" | Sort-Object FullName -Descending | Select-Object -First 1
if (-not $winmd) { throw "Windows 10/11 SDK required" }
& "$base\csc.exe" /nologo /optimize+ /target:exe /out:build\OrbitSpeech.exe "/r:$($winmd.FullName)" "/r:$runtime" "/r:$base\System.Runtime.WindowsRuntime.dll" /r:System.Web.Extensions.dll build\Speech.cs
exit $LASTEXITCODE
