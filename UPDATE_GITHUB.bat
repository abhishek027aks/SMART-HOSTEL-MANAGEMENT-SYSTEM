@echo off
color 0A
title GitHub Auto Sync

REM ===== PROJECT PATH =====
cd /d "F:\Project\SMART HOSTEL MANAGEMENT SYSTEM"

echo.
echo ======================================
echo    SMART HOSTEL MANAGEMENT SYSTEM
echo         AUTO GITHUB SYNC
echo ======================================
echo.

echo [1/4] Pulling latest changes...
git pull origin main

echo.
echo [2/4] Adding all files...
git add .

echo.
echo [3/4] Creating commit...
git commit -m "Auto Update %date% %time%"

echo.
echo [4/4] Uploading to GitHub...
git push origin main

echo.
echo ======================================
echo         UPLOAD COMPLETED
echo ======================================
echo.

pause