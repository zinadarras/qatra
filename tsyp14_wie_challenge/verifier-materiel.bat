@echo off
cd /d "%~dp0"
> materiel.txt (
echo --- IP ---
ipconfig | findstr /i "IPv4 Wi-Fi Ethernet carte"
echo --- pio ---
where pio 2>&1
if exist "%USERPROFILE%\.platformio\penv\Scripts\pio.exe" echo PIO_VSCODE=%USERPROFILE%\.platformio\penv\Scripts\pio.exe
echo --- ports COM ---
powershell -NoProfile -Command "Get-CimInstance Win32_SerialPort | Select-Object DeviceID,Description | Format-Table -AutoSize; Get-PnpDevice -PresentOnly | Where-Object { $_.FriendlyName -match \"COM[0-9]\" } | Select-Object FriendlyName,Status | Format-Table -AutoSize"
echo --- wifi ---
netsh wlan show interfaces | findstr /i "SSID Bande Band Canal"
echo --- pare-feu 1883 ---
netsh advfirewall firewall show rule name="MQTT 1883" 2>&1 | findstr /i "Nom Rule Activ"
)
