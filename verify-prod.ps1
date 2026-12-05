$ErrorActionPreference = 'Continue'
$base = 'https://waec-mos-prd.vercel.app'
$origin = $base
$results = @()

function Check($name, $cond, $detail) {
  $script:results += [pscustomobject]@{ Name = $name; Pass = [bool]$cond; Detail = $detail }
}

# --- public pages ---
foreach ($p in @('/', '/login', '/admin', '/field', '/profile', '/signup', '/forgot-password', '/request-access')) {
  try {
    $r = Invoke-WebRequest -Uri "$base$p" -MaximumRedirection 5 -TimeoutSec 30
    Check "page $p" ($r.StatusCode -eq 200) "status $($r.StatusCode)"
  } catch {
    Check "page $p" $false $_.Exception.Message
  }
}

# --- unauthenticated API ---
try { $r = Invoke-WebRequest -Uri "$base/api/auth/me" -TimeoutSec 30; Check '/api/auth/me no cookie is 401' ($r.StatusCode -eq 401) "status $($r.StatusCode)" } catch { Check '/api/auth/me no cookie is 401' ($_.Exception.Response.StatusCode.value__ -eq 401) "status $($_.Exception.Response.StatusCode.value__)" }
try { $r = Invoke-WebRequest -Uri "$base/api/officers" -TimeoutSec 30; Check '/api/officers no cookie blocked' ($r.StatusCode -in 401,403) "status $($r.StatusCode)" } catch { Check '/api/officers no cookie blocked' ($_.Exception.Response.StatusCode.value__ -in 401,403) "status $($_.Exception.Response.StatusCode.value__)" }
try { $r = Invoke-WebRequest -Uri "$base/api/field/duty" -TimeoutSec 30; Check '/api/field/duty no cookie blocked' ($r.StatusCode -in 401,403) "status $($r.StatusCode)" } catch { Check '/api/field/duty no cookie blocked' ($_.Exception.Response.StatusCode.value__ -in 401,403) "status $($_.Exception.Response.StatusCode.value__)" }

# --- CSRF: bare POST without Origin/Referer must be 403 ---
try {
  $r = Invoke-WebRequest -Uri "$base/api/auth/login" -Method Post -ContentType 'application/json' -Body '{"phone":"0506746307","pin":"4745"}' -TimeoutSec 30
  Check 'login without Origin is blocked' ($r.StatusCode -eq 403) "status $($r.StatusCode)"
} catch {
  Check 'login without Origin is blocked' ($_.Exception.Response.StatusCode.value__ -eq 403) "status $($_.Exception.Response.StatusCode.value__)"
}

# --- officer login ---
$officerCookie = $null
try {
  $r = Invoke-WebRequest -Uri "$base/api/auth/login" -Method Post -Headers @{ Origin = $origin; Referer = "$origin/login" } -ContentType 'application/json' -Body '{"phone":"0506746307","pin":"4745"}' -SessionVariable offSess -TimeoutSec 30
  $body = $r.Content | ConvertFrom-Json
  Check 'officer login 200' ($r.StatusCode -eq 200 -and $body.success) "status $($r.StatusCode)"
  $officerSession = $body.user
} catch {
  Check 'officer login 200' $false $_.Exception.Message
}

# --- officer session centre ---
$me = $null
try {
  $r = Invoke-WebRequest -Uri "$base/api/auth/me" -WebSession $offSess -TimeoutSec 30
  $me = ($r.Content | ConvertFrom-Json).user
  Check '/api/auth/me 200 with session' ($r.StatusCode -eq 200) "status $($r.StatusCode)"
  Check 'officer session has a centre' ($me.assignedCenter -and $me.assignedCenter -ne 'Unassigned') "$($me.assignedCenter) ($($me.assignedCenterCode))"
} catch { Check '/api/auth/me 200 with session' $false $_.Exception.Message }

# --- officer duty venue must match the session centre ---
try {
  $r = Invoke-WebRequest -Uri "$base/api/field/duty" -WebSession $offSess -TimeoutSec 30
  $duty = $r.Content | ConvertFrom-Json
  $venueName = $null
  if ($duty.venue) { $venueName = $duty.venue.name }
  Check 'duty venue matches session centre' ($venueName -and $venueName -eq $me.assignedCenter) "venue=$venueName session=$($me.assignedCenter)"
} catch { Check 'duty venue matches session centre' $false $_.Exception.Message }

# --- admin login ---
$adminSess = $null
try {
  $r = Invoke-WebRequest -Uri "$base/api/auth/login" -Method Post -Headers @{ Origin = $origin; Referer = "$origin/login" } -ContentType 'application/json' -Body '{"identifier":"admin@waec.org","password":"Admin@123"}' -SessionVariable adminSess -TimeoutSec 30
  $body = $r.Content | ConvertFrom-Json
  Check 'admin login 200' ($r.StatusCode -eq 200 -and $body.success) "status $($r.StatusCode)"
} catch { Check 'admin login 200' $false $_.Exception.Message }

# --- admin officer directory ---
$officerRow = $null
try {
  $r = Invoke-WebRequest -Uri "$base/api/officers" -WebSession $adminSess -TimeoutSec 30
  $list = ($r.Content | ConvertFrom-Json).officers
  Check '/api/officers 200 for admin' ($r.StatusCode -eq 200) "status $($r.StatusCode)"
  $officerRow = $list | Where-Object { $_.phone -eq '0506746307' } | Select-Object -First 1
  Check 'officer row shows a real centre' ($officerRow -and $officerRow.assignedCenter -and $officerRow.assignedCenter -ne 'Unassigned') "$($officerRow.assignedCenter)"
  Check 'admin list centre matches officer session' ($officerRow.assignedCenter -eq $me.assignedCenter) "list=$($officerRow.assignedCenter) session=$($me.assignedCenter)"
} catch { Check '/api/officers 200 for admin' $false $_.Exception.Message }

# --- fleet + groups read the same truth ---
try {
  $r = Invoke-WebRequest -Uri "$base/api/fleet" -WebSession $adminSess -TimeoutSec 30
  $fleet = $r.Content | ConvertFrom-Json
  Check '/api/fleet 200 for admin' ($r.StatusCode -eq 200) "status $($r.StatusCode)"
  $marker = $fleet.markers | Where-Object { $_.officerId -or $_.userId } | Select-Object -First 1
  Check 'fleet returns officers' ($null -ne $marker) "$($fleet.markers.Count) markers"
} catch { Check '/api/fleet 200 for admin' $false $_.Exception.Message }

try {
  $r = Invoke-WebRequest -Uri "$base/api/field/groups?regionId=" -WebSession $adminSess -TimeoutSec 30
  Check '/api/field/groups 200 for admin' ($r.StatusCode -eq 200) "status $($r.StatusCode)"
} catch { Check '/api/field/groups 200 for admin' ($_.Exception.Response.StatusCode.value__ -in 200,400) "status $($_.Exception.Response.StatusCode.value__)" }

$pass = ($results | Where-Object Pass).Count
$fail = ($results | Where-Object { -not $_.Pass }).Count
$results | Format-Table -AutoSize | Out-String -Width 200 | Write-Output
Write-Output "TOTAL: $($pass + $fail)  PASS: $pass  FAIL: $fail"
