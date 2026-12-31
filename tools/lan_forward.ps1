# Expose the BLOODSPORT dev server (running in WSL with `tools/serve.sh 8137 lan`) to the local network.
# Run from an elevated PowerShell on the Windows host:
#   powershell -ExecutionPolicy Bypass -File lan_forward.ps1           # add or refresh
#   powershell -ExecutionPolicy Bypass -File lan_forward.ps1 -Remove   # undo everything
# It forwards <each LAN IPv4>:8137 to WSL's current address and adds one firewall rule that only
# accepts connections from the local subnet. WSL's address can change after a reboot or
# `wsl --shutdown`; rerun this script to refresh the forward.
param([int]$Port = 8137, [string]$Distro = "Ubuntu", [switch]$Remove)
$ErrorActionPreference = "Stop"
$ruleName = "BLOODSPORT dev server (LAN $Port)"

# Clear any forward this script made earlier (they all use this listen port).
$existing = netsh interface portproxy show v4tov4 | Select-String "^\s*(\d+\.\d+\.\d+\.\d+)\s+$Port\s"
foreach ($m in $existing) {
    netsh interface portproxy delete v4tov4 listenaddress=$($m.Matches[0].Groups[1].Value) listenport=$Port | Out-Null
}
Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule

if ($Remove) { Write-Host "Removed the port $Port forward and firewall rule."; return }

$wslIp = (wsl.exe -d $Distro -- hostname -I).Trim().Split(" ")[0]
if (-not $wslIp) { throw "Could not read WSL's address; is the $Distro distro running?" }

# Listen on the real LAN addresses only (not 0.0.0.0) so WSL's own localhost relay keeps 127.0.0.1:$Port.
$lanIps = Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object { $_.PrefixOrigin -in "Dhcp", "Manual" -and $_.IPAddress -notlike "169.254.*" -and
                   $_.InterfaceAlias -notlike "*WSL*" -and $_.InterfaceAlias -ne "vEthernet (Default Switch)" } |
    Select-Object -ExpandProperty IPAddress
foreach ($ip in $lanIps) {
    netsh interface portproxy add v4tov4 listenaddress=$ip listenport=$Port connectaddress=$wslIp connectport=$Port | Out-Null
}
New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port `
    -RemoteAddress LocalSubnet -Profile Any | Out-Null

Write-Host "Forwarding to WSL at ${wslIp}:$Port. Open one of these from another device on the network:"
foreach ($ip in $lanIps) { Write-Host "  http://${ip}:$Port/" }
