# Jeopardy Maker

Build your own Jeopardy-style game show and play it with friends. You host from your browser, and everyone else buzzes in from their own phone or computer. No install and no account.

**[Make or host a game](https://jokerdy-jlb.github.io/jeopardy/host.html)** · **[Join a game](https://jokerdy-jlb.github.io/jeopardy/)**

## How to play

1. Open the [host page](https://jokerdy-jlb.github.io/jeopardy/host.html) and build a board, or start from the sample.
2. Click **Host this game**, then send your friends the invite link or the game code.
3. Friends open the link, type a name and join.
4. Optional: click **Open TV display** for a big-screen view with no answers on it.

Keep the host tab open while you play, because the game runs inside it. If you screen share, share the TV display, not the host screen.

Want to try it alone first? **Test game** fills the room with placeholder players who buzz, wager and answer on their own.

## What you can do

**Build the game your way**
- As many boards and minigames as you like, in any order
- Your own board sizes, clue values and Daily Doubles
- Pictures, sound and video in clues
- Present the categories one at a time before showing a board

**Set the rules**
- Play solo or in teams
- Buzz and answer time limits, or no limit so the host decides
- Starting score, wrong-answer penalties and wager limits
- Optionally open the buzzers right away, or hide the clue when someone buzzes
- Undo your last step, and fix any score by hand

**Make it look like yours**
- Theme color, font and background picture
- Your own buzzer, right, wrong and game-over sounds
- A podium, confetti and awards at the end of the game

## Minigames

| Minigame | How it works |
| --- | --- |
| Final Jeopardy | Everyone wagers and writes an answer |
| Guess the Song | A song plays from YouTube or your own sound file; buzz in or type a guess |
| Fast Money | Survey-style questions where each answer is worth points |
| Guess the Blank | Pictures get more obvious, and worth less, until someone gets it |
| Steal Wheel | Spin to gain, lose, steal or swap points |
| Bluff | Invent a fake answer, then spot the true one |
| Timeline | Put items in the right order |

## Saving your games

Games are saved in your browser, on your computer. Use **Export** to keep a backup file or move a game to another computer, and **Import** to load it.

## Troubleshooting

- **A friend can't connect.** Some school, work and mobile networks block direct connections between players. Try a different network.
- **A song won't play.** Some YouTube videos can't be played on other sites. Pick a different upload of the song, or upload a sound file instead.
- **Ads play before a song.** That comes from YouTube. Upload a sound file (MP3 works everywhere, up to 10 MB) to avoid them.

## How it works

The whole game is a static website. The host's browser runs it, and players connect to the host directly using [PeerJS](https://peerjs.com/) (WebRTC). PeerJS's public server and Google's STUN servers are used to set up the connection.

---

A fan-made project, not affiliated with or endorsed by *Jeopardy!* or its owners.
