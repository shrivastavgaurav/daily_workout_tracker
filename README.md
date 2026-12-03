# Daily Pulse — Workout Tracker

A zero-build, offline-ready mobile-first PWA for tracking a daily bodyweight & conditioning routine with minimal laptop/device overhead.

## Features
- **8-exercise starter routine** (Push Ups, Sit Ups, Bodyweight Squats, Plank, Shadowboxing, Front Kicks, Knee Strikes, Mountain Climbers).
- **Built-in countdown timers** for Plank and Shadowboxing with Web Audio API beeps (no external audio files).
- **Progressive overload nudges:** Automatically suggests small target increases after 2 consecutive comfortable sessions hitting your top target.
- **Streak & 14-day activity strip** to build daily consistency.
- **Portable JSON Export/Import:** Back up your history or migrate it to a native mobile app later.

## How to Use on Your Dedicated Phone
PWAs require `http://localhost` or HTTPS (or local Wi-Fi HTTP in Chrome/Edge) to install onto the home screen:

1. Serve the folder briefly from your laptop (zero heavy tools needed):
   ```powershell
   cd C:\Personal_Data\Gaurav\Code\Git\daily-workout-tracker
   python -m http.server 8090
   ```
2. Find your laptop's local IP (`ipconfig` -> IPv4 Address, e.g. `192.168.1.50`).
3. On your phone (connected to the same Wi-Fi), open `http://<YOUR_LAPTOP_IP>:8090` in Chrome/Safari.
4. Tap **Add to Home Screen** (or **Install App**). Once cached by the service worker, it works offline on the phone even when your laptop is off!
