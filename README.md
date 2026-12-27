<p align="center"><img src="public/icon.svg" width="96" alt=""></p>
<h1 align="center">Two Bam</h1>
<p align="center">Self-hosted American mahjong for people who are learning.</p>

![Two Bam on a computer and a phone, mid-game, with the guide suggesting a discard](docs/hero.png)

Two Bam teaches the game, then sits beside you while you play. Practice against the computer at your own pace, or invite friends to join from their own phone, tablet or computer.

## Features

- **Interactive lessons**, from telling a Bam from a Crak to playing at a real table. Once you add a yearly card, they teach from it.
- **A guide that explains itself.** It shows the hands you're closest to, suggests a discard and says why, and tells you whether a tile is worth calling. Set it to always on, only when you ask, or off.
- **The full game:** the Charleston with blind passes, the courtesy trade, calling, exposures, joker swaps and scoring.
- **Play with friends** using a link or a 4-letter code. Computer players fill the empty seats.
- **No timers.** The game waits for you, and saves itself if you close the page or restart the server.
- **Easy-to-read tiles** with names and numbers on them, which you can turn off later.
- **Your tiles, your way.** Drag tiles to arrange them, or sort by suit or by best hand.
- **Look up any hand.** The card is laid out like a printed one. Filter it by section or tiles, and tap a line to see it in tiles. It can stay open while you play.
- **Yearly cards.** Add a card file to your server and everyone can choose it. When a new year's card appears, the game offers it.
- **Small and private.** One container, no database, no outside services.

## A look around

![Four phone screens: a lesson, the Charleston, a call with advice, and the result of a hand](docs/phones.png)

| Tablet | The card of hands |
| --- | --- |
| <img src="docs/tablet.png" width="360" alt="A game on a tablet"> | <img src="docs/card.png" width="520" alt="The practice card, with example tiles for each hand"> |

![The home screen](docs/home.png)

## Run it

Download the sample [compose file](compose.example.yaml) and [settings file](.env.example), then start it:

```sh
mkdir twobam && cd twobam
curl -fsSL -o compose.yaml https://raw.githubusercontent.com/mstras/twobam/main/compose.example.yaml
curl -fsSL -o .env https://raw.githubusercontent.com/mstras/twobam/main/.env.example
docker compose up -d
```

Edit `.env` first if you want a password or a different port.

To build it yourself instead, clone the repo and run `docker compose up -d --build`.

Open `http://your-server:8236`.

| Variable | Default | What it does |
| --- | --- | --- |
| `TWOBAM_VERSION` | `0.3.2` | Image version to run (sample compose file only) |
| `TWOBAM_PORT` | `8236` | Port on the host |
| `TWOBAM_PASSWORD` | none | One shared password for everyone. Set it if the game is reachable from the internet. |
| `TWOBAM_DATA` | `./data` | Where games and cards are saved |
| `PUID`, `PGID` | `1000` | User that owns the data folder |

Behind a reverse proxy, WebSockets must be allowed on `/ws`.

## The card of hands

The built-in practice card is original to this project. It is **not** the National Mah Jongg League card, and it isn't affiliated with the League. The League's hands are copyrighted, so they aren't included.

### Add a card you own

Cards are text files in the `cards` folder inside your data folder, named by year, such as `data/cards/2027.txt`. Only someone with access to the server can add or change them. Players can only choose which one to use.

```sh
chmod 644 2027.txt
docker cp 2027.txt twobam:/data/cards/2027.txt
```

The game picks up new and changed files within 20 seconds. If a line has a mistake, it's skipped and `docker logs twobam` says which one. To remove a card, delete its file.

Each line of the file is one hand, and `#` starts a section:

```text
# My section
FF 2222a 4444b 6666c | 25 | "Three suits"
111a 222a 3333a 4444a / 111a 222a 3333b 4444b | 25 | run | "One or two suits"
FF 11a 22a 33a 44b 55b 66b | 50 | concealed
```

`/` separates versions of the same hand, `run` means the numbers can slide up or down, and the quoted note is shown under the hand. Anyone who can open your copy of the game can see its cards, so set a password if it's on the internet.

| Write | Meaning |
| --- | --- |
| `222a` | Pung of 2s in suit a. Letters `a`, `b` and `c` are always different suits. |
| `DDDa` | Dragons that match suit a |
| `RRR` `GGG` `000` | Red dragons, green dragons and soaps |
| `NEWS` `2027a` | One of each |
| `FF` | Flowers |

## Rules in brief

- 152 tiles: suits, winds, dragons, 8 flowers and 8 jokers.
- Charleston: right, across, left, with a second round if everyone agrees, then a courtesy trade. Blind passes are allowed on the last pass of each round.
- Jokers work in sets of three or more, and can be swapped off the table for the real tile on your turn.
- A win on a discard costs the discarder double. A self-drawn win costs everyone double. Winning without jokers doubles the score, except for singles-and-pairs hands.

Friends can take a computer player's seat at any time. If someone disconnects for 45 seconds while others are playing, the computer plays for them until they return. If nobody is connected, the game waits.

## Development

`npm start` runs the server. `npm test` plays 200 full hands and checks that no tile is lost and scores balance.

Code: MIT. Fonts and character outlines (Caprasimo, Hanken Grotesk, Noto Serif TC): SIL Open Font License 1.1.
