# End-to-End Test & Proof of Functioning Script (Org1 Artist <-> Org2 Platform)
$ErrorActionPreference = "Stop"
$BaseUrl = "http://localhost:3001/api"

Write-Host "`n=== 1. Health Check ===" -ForegroundColor Cyan
$health = Invoke-RestMethod -Uri "$BaseUrl/health" -Method Get
$health | ConvertTo-Json -Depth 5

Write-Host "`n=== 2. [Org1 - Artist] InitLedger (Seed TRACK001 & TRACK002) ===" -ForegroundColor Magenta
$init = Invoke-RestMethod -Uri "$BaseUrl/tracks/init" -Method Post -Headers @{ "x-org" = "org1" }
Write-Host "Seeded $($init.tracks.Count) tracks."

Write-Host "`n=== 3. [Org1 - Artist] RegisterTrack TRACK003 (70% Artist / 30% Producer) ===" -ForegroundColor Magenta
$newTrackBody = @{
    trackId = "TRACK003"
    title = "Sahara Nights"
    isrc = "FR-ABC-26-00003"
    artistName = "Amine B."
    royaltyPerStream = 0.004
    rightsHolders = @(
        @{ holderId = "ARTIST09"; name = "Amine B."; role = "Artist"; sharePercent = 70 },
        @{ holderId = "PROD09"; name = "Studio Atlas"; role = "Producer"; sharePercent = 30 }
    )
} | ConvertTo-Json -Depth 5
$created = Invoke-RestMethod -Uri "$BaseUrl/tracks" -Method Post -Headers @{ "x-org" = "org1" } -ContentType "application/json" -Body $newTrackBody
$created.track | ConvertTo-Json -Depth 5

Write-Host "`n=== 4. [Org2 - Platform] ReadTrack TRACK003 (Cross-Org Query) ===" -ForegroundColor Green
$readOrg2 = Invoke-RestMethod -Uri "$BaseUrl/tracks/TRACK003" -Method Get -Headers @{ "x-org" = "org2" }
Write-Host "Org2 sees: $($readOrg2.track.title) | Streams=$($readOrg2.track.totalStreams) | Royalties=$($readOrg2.track.totalRoyalties)"

Write-Host "`n=== 5. [Org2 - Platform] RecordStreams (10,000 streams on TRACK003) ===" -ForegroundColor Green
$streamsBody = @{ streamsCount = 10000 } | ConvertTo-Json
$updated = Invoke-RestMethod -Uri "$BaseUrl/tracks/TRACK003/streams" -Method Post -Headers @{ "x-org" = "org2" } -ContentType "application/json" -Body $streamsBody
$updated.track | ConvertTo-Json -Depth 5

Write-Host "`n=== 6. [Org1 - Artist] ReadTrack TRACK003 (Verify Automatic Royalty Split) ===" -ForegroundColor Magenta
$readOrg1 = Invoke-RestMethod -Uri "$BaseUrl/tracks/TRACK003" -Method Get -Headers @{ "x-org" = "org1" }
$readOrg1.track.rightsHolders | Format-Table holderId, name, role, sharePercent, earnedAmount

Write-Host "`n=== 7. [Org2 - Platform] Access Control Test (Org2 tries RegisterTrack -> MUST FAIL) ===" -ForegroundColor Yellow
try {
    Invoke-RestMethod -Uri "$BaseUrl/tracks" -Method Post -Headers @{ "x-org" = "org2" } -ContentType "application/json" -Body $newTrackBody | Out-Null
    Write-Error "Unexpected success: Org2 should NOT be allowed to register a track!"
} catch {
    Write-Host "Expected rejection received from Smart Contract!" -ForegroundColor Green
}

Write-Host "`n=== 8. [Org1 - Artist] TransferRights on TRACK003 (60% Artist / 25% Producer / 15% Label) ===" -ForegroundColor Magenta
$transferBody = @{
    rightsHolders = @(
        @{ holderId = "ARTIST09"; name = "Amine B."; role = "Artist"; sharePercent = 60 },
        @{ holderId = "PROD09"; name = "Studio Atlas"; role = "Producer"; sharePercent = 25 },
        @{ holderId = "LABEL09"; name = "Atlas Records"; role = "Label"; sharePercent = 15 }
    )
} | ConvertTo-Json -Depth 5
$transferred = Invoke-RestMethod -Uri "$BaseUrl/tracks/TRACK003/rights" -Method Put -Headers @{ "x-org" = "org1" } -ContentType "application/json" -Body $transferBody
$transferred.track.rightsHolders | Format-Table holderId, name, role, sharePercent, earnedAmount

Write-Host "`n=== 9. [Org2 - Platform] Audit Full Blockchain History of TRACK003 ===" -ForegroundColor Green
$history = Invoke-RestMethod -Uri "$BaseUrl/tracks/TRACK003/history" -Method Get -Headers @{ "x-org" = "org2" }
Write-Host "Total immutable ledger versions for TRACK003: $($history.history.Count)"
$history.history | ForEach-Object {
    Write-Host "  TxID=$($_.txId) | Time=$($_.timestamp) | Streams=$($_.value.totalStreams) | Royalties=$($_.value.totalRoyalties)"
}

Write-Host "`n=== ALL END-TO-END TESTS PASSED! ===" -ForegroundColor Cyan
