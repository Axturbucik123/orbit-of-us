# Orbit of Us

A private two-player realtime browser game for a Google Meet date night.

## What it is
You and Lina join the same 5-letter room code and complete 3 cooperative stages:

1. **Pulse Sync** – both hold **Space** together to charge the heart.
2. **Mirror Garden** – both move onto mirrored glowing pads at the same time.
3. **Star Weave** – stay close and move together until the secret message unlocks.

The game is designed to feel soft, cute, intimate, and surprisingly polished.

## Local run
```bash
npm install
npm start
```
Then open `http://localhost:3000`

## Deploy on Render
1. Put this folder in a GitHub repo.
2. Go to Render and create a **Web Service** from the repo.
3. Render supports Node web services and inbound WebSocket connections, which this game needs. It also offers free web services for hobby/testing use. citeturn0search0turn0search3turn0search9turn0search15
4. Build command: `npm install`
5. Start command: `npm start`
6. After deploy, open your Render URL and create a room.

## Why Render over Vercel
Render web services support WebSockets, which are essential for this realtime room-based game. Render explicitly contrasts this with Vercel in its docs. citeturn0search24turn0search0

## Controls
- Move: **WASD** or **Arrow keys**
- Stage 1 charge: **Hold Space**
- Optional quick reposition: click/tap on the play area

## Tonight workflow
1. Deploy it.
2. Open the site yourself.
3. Create a room.
4. Send Lina the room code.
5. Stay on Google Meet and play while talking.

