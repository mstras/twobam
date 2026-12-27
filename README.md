<p align="center"><img src="public/icon.svg" width="96" alt=""></p>
<h1 align="center">Two Bam</h1>
<p align="center">Self-hosted American mahjong for people who are learning.</p>

![Two Bam on a computer and a phone, mid-game, with the guide suggesting a discard](docs/hero.png)

Two Bam teaches the game, then sits beside you while you play. Practice against the computer at your own pace, or invite friends to join from their own phone, tablet or computer.

## Features

- **Seven interactive lessons**, from telling a Bam from a Crak to swapping jokers.
- **A guide that explains itself.** It shows the hands you're closest to, suggests a discard and says why, and tells you whether a tile is worth calling. Set it to always on, only when you ask, or off.
- **The full game:** the Charleston with blind passes, the courtesy trade, calling, exposures, joker swaps and scoring.
- **Play with friends** using a link or a 4-letter code. Computer players fill the empty seats.
- **No timers.** The game waits for you, and saves itself if you close the page or restart the server.
- **Easy-to-read tiles** with names and numbers on them, which you can turn off later.
- **Your own card.** Type in the hands from a card you own, and the guide and computer players use them.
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
| `TWOBAM_VERSION` | `0.1.0` | Image version to run (sample compose file only) |
| `TWOBAM_PORT` | `8236` | Port on the host |
| `TWOBAM_PASSWORD` | none | One shared password for everyone. Set it if the game is reachable from the internet. |
| `TWOBAM_DATA` | `./data` | Where games and your own card are saved |
| `PUID`, `PGID` | `1000` | User that owns the data folder |

Behind a reverse proxy, WebSockets must be allowed on `/ws`.

## The card of hands

The built-in practice card is original to this project. It is **not** the National Mah Jongg League card, and it isn't affiliated with the League. To play with a card you own, open "See the card of hands", then "My own card", and type in its hands. Then choose "My card" in the table settings. Hands are stored in `data/card.json`.

| Write | Meaning |
| --- | --- |
| `222a` | Pung of 2s in suit a. Letters `a`, `b` and `c` are always different suits. |
| `DDDa` | Dragons that match suit a |
| `RRR` `GGG` `000` | Red, green and white dragons |
| `NEWS` `2027a` | One of each |
| `FF` | Flowers |

Tick "Any run or any number" when the numbers can slide. Alternatives on one line ("or") go in as separate hands.

## Rules in brief

- 152 tiles: suits, winds, dragons, 8 flowers and 8 jokers.
- Charleston: right, across, left, with a second round if everyone agrees, then a courtesy trade. Blind passes are allowed on the last pass of each round.
- Jokers work in sets of three or more, and can be swapped off the table for the real tile on your turn.
- A win on a discard costs the discarder double. A self-drawn win costs everyone double. Winning without jokers doubles the score, except for singles-and-pairs hands.

Friends can take a computer player's seat at any time. If someone disconnects for 45 seconds while others are playing, the computer plays for them until they return. If nobody is connected, the game waits.

## Development

`npm start` runs the server. `npm test` plays 200 full hands and checks that no tile is lost and scores balance.

Code: MIT. Fonts and character outlines (Caprasimo, Hanken Grotesk, Noto Serif TC): SIL Open Font License 1.1.
