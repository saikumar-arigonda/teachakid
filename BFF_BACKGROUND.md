# Running BFF API in Background (Mac)

## Problem
When your Mac enters sleep mode or is locked, the foreground BFF process stops, students can't connect.

## Solutions

### **Option 1: PM2 (Recommended - Production Ready)**

#### Installation
```bash
npm install -g pm2
```

#### Start BFF with PM2
```bash
cd /Users/saikumararigonda/Desktop/sai-tech-solution/bff-api
pm2 start server.js --name "bff-api"
```

#### Auto-restart on Mac Reboot
```bash
pm2 startup
pm2 save
```

#### Useful Commands
```bash
pm2 status              # Check if running
pm2 logs bff-api        # View logs
pm2 restart bff-api     # Restart
pm2 stop bff-api        # Stop
pm2 delete bff-api      # Remove from auto-start
```

#### Check Status
```bash
# Monitor in real-time
pm2 monit

# View all running processes
pm2 list
```

---

### **Option 2: LaunchAgent (Native Mac - Permanent)**

#### Create Launch Configuration
```bash
cat > ~/Library/LaunchAgents/com.saitech.bff.plist <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>Label</key>
    <string>com.saitech.bff</string>
    <key>ProgramArguments</key>
    <array>
        <string>/usr/local/bin/node</string>
        <string>/Users/saikumararigonda/Desktop/sai-tech-solution/bff-api/server.js</string>
    </array>
    <key>RunAtLoad</key>
    <true/>
    <key>KeepAlive</key>
    <true/>
    <key>StandardOutPath</key>
    <string>/tmp/bff-out.log</string>
    <key>StandardErrorPath</key>
    <string>/tmp/bff-err.log</string>
    <key>WorkingDirectory</key>
    <string>/Users/saikumararigonda/Desktop/sai-tech-solution/bff-api</string>
    <key>EnvironmentVariables</key>
    <dict>
        <key>PATH</key>
        <string>/usr/local/bin:/usr/bin:/bin</string>
    </dict>
</dict>
</plist>
EOF
```

#### Load the Service
```bash
launchctl load ~/Library/LaunchAgents/com.saitech.bff.plist
```

#### Check Status
```bash
launchctl list | grep bff
```

#### Stop/Restart
```bash
launchctl unload ~/Library/LaunchAgents/com.saitech.bff.plist
launchctl load ~/Library/LaunchAgents/com.saitech.bff.plist
```

---

### **Option 3: nohup (Simple, Temporary)**

```bash
cd /Users/saikumararigonda/Desktop/sai-tech-solution/bff-api
nohup npm start > bff.log 2>&1 &
```

**Note:** Process dies on Mac reboot. Only use for quick testing.

---

## Recommended Setup
**Use PM2** - balances ease of use with reliability:
```bash
# One-time setup
npm install -g pm2
cd /Users/saikumararigonda/Desktop/sai-tech-solution/bff-api
pm2 start server.js --name "bff-api"
pm2 startup
pm2 save

# Then: BFF runs forever, even after Mac restart!
```

## Testing
```bash
# Check if BFF is running
curl http://localhost:3000/api/status

# Should return: {"status": "BFF is Online", "database": "Connected"}
```

## Troubleshooting

**BFF not responding?**
```bash
pm2 logs bff-api
```

**Port already in use?**
```bash
lsof -i :3000
kill -9 <PID>
```

**Need to rebuild?**
```bash
cd bff-api
npm install
pm2 restart bff-api
```
