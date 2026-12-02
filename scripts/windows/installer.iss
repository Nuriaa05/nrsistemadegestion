#ifndef AppVersion
  #error Indicá AppVersion al compilar.
#endif
#ifndef PayloadPath
  #error Indicá PayloadPath al compilar.
#endif
#ifndef OutputPath
  #error Indicá OutputPath al compilar.
#endif

[Setup]
AppId={{318F0BC2-C9C9-47DB-9867-21F48127CE2D}
AppName=NR Sistema de Gestión
AppVersion={#AppVersion}
VersionInfoVersion={#AppVersion}
AppPublisher=NR Sistema de Gestión
DefaultDirName={localappdata}\Programs\NR Sistema de Gestión
DefaultGroupName=NR Sistema de Gestión
DisableProgramGroupPage=no
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.19041
OutputDir={#OutputPath}
OutputBaseFilename=NR-Sistema-de-Gestion-Setup-{#AppVersion}-x64
SetupIconFile={#PayloadPath}\nr-sistema-de-gestion-{#AppVersion}.ico
UninstallDisplayIcon={app}\nr-sistema-de-gestion-{#AppVersion}.ico
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes
RestartApplications=no
InfoBeforeFile={#PayloadPath}\LEEME.txt

[Languages]
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"

[Tasks]
Name: "desktopicon"; Description: "Crear un acceso directo en el escritorio"

[Dirs]
Name: "{localappdata}\NRSistemaDeGestion\backups"; Flags: uninsneveruninstall
Name: "{localappdata}\NRSistemaDeGestion\logs"; Flags: uninsneveruninstall

[Files]
Source: "{#PayloadPath}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\NR Sistema de Gestión"; Filename: "{app}\NR Sistema de Gestión.exe"; IconFilename: "{app}\nr-sistema-de-gestion-{#AppVersion}.ico"
Name: "{group}\Datos y backups"; Filename: "{localappdata}\NRSistemaDeGestion"
Name: "{group}\Desinstalar"; Filename: "{uninstallexe}"
Name: "{autodesktop}\NR Sistema de Gestión"; Filename: "{app}\NR Sistema de Gestión.exe"; IconFilename: "{app}\nr-sistema-de-gestion-{#AppVersion}.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\NR Sistema de Gestión.exe"; Description: "Abrir NR Sistema de Gestión"; Flags: nowait postinstall skipifsilent

[UninstallRun]
Filename: "{app}\NR Sistema de Gestión.exe"; Parameters: "--stop"; Flags: runhidden waituntilterminated; RunOnceId: "StopNRSistemaDeGestion"

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ExitCode: Integer;
begin
  Result := '';
  if FileExists(ExpandConstant('{app}\NR Sistema de Gestión.exe')) then
  begin
    if not Exec(ExpandConstant('{app}\NR Sistema de Gestión.exe'), '--stop', '', SW_HIDE, ewWaitUntilTerminated, ExitCode) then
      Result := 'No se pudo cerrar NR Sistema de Gestión. Cerralo desde el icono junto al reloj y volvé a intentar.'
    else if ExitCode <> 0 then
      Result := 'NR Sistema de Gestión todavía está en ejecución. Cerralo antes de actualizar.';
  end;
end;
