# John Noriega — software engineering portfolio

A portfolio and small publishing service built with HTML, CSS, JavaScript, Node.js, Express, WebSockets, and SQLite. The site presents selected work across fintech, payments, real-time applications, and AI-enabled business systems.

## Architecture

```text
Browser ──HTTP──▶ Express ──SQL──▶ SQLite
   │                  │
   └──WebSocket───────┘
```

- Express serves the portfolio, résumé, and JSON API.
- SQLite stores public field notes without requiring an external database service.
- Publishing endpoints use a timing-safe admin-key comparison and a stricter rate limit.
- Helmet applies a restrictive content security policy and other browser security headers.
- The WebSocket server validates origins, limits payloads and connections, and disables compression.
- Graceful shutdown closes active sockets and the database connection.

The deliberately small stack keeps deployment and operations proportional to a personal site while still exercising production concerns such as validation, authentication, observability, resource limits, and automated API tests.

## Run locally

Requires Node.js 24 or newer. The repository's `.node-version` is the source of truth for development and deployment.

```sh
npm ci
npm start
```

Open [http://localhost:3000](http://localhost:3000). The application creates `blog.db` and seeds starter field notes on its first run.

## Replay Age of Experience without a browser

Run `npm run simulate -- 42 3` to play seeds 42, 43 and 44 with the built-in commanders. Omit the count for one match. Each line reports the seed, winning colony and game seconds. A `stalemate` means no army can recruit again. A `timeout` means the runner stopped an unfinished battle at 20 game minutes. Neither needs a model download or API key.

The runner uses the same engine as the site, with a per-match random stream and fixed 50 ms steps. Live games still use frame timing and fresh randomness. `npm test` checks a recorded battle, controller handoffs and diplomacy.

`assets/game/engine.js` runs each colony’s economy, combat and commander in that order. The planner supplies both built-in decisions and WebMCP recommendations. The engine validates orders from the planner, browser controls and external agents. `assets/skirmish.js` handles the screen, clock and controls; `assets/game/renderer.js` draws the 3D or painted battlefield.

Spectator cards estimate each civilization’s chance of winning from town and gate health, surviving troop HP, workers, recruitment supplies, alliances and nearby attackers. The estimates use a shared softmax model fitted to snapshots every five game seconds from seeds 1–50, with equal weight per match. They assume one survivor and don’t predict stalemates. WebMCP commanders may play differently from the built-in opponents used for training. Forecasts run locally and never influence orders.

## Play Age of Experience with WebMCP

Open `/#skirmish` in a WebMCP-enabled browser on localhost or HTTPS. Keep the game in view. Each tab runs its own match. Agents must connect to the same tab to play together. The manual controls work without WebMCP.

- `skirmish_state` takes `{}` and returns the phase, resources, controllers, queues, workers, troops, landmark plots and recent events. Use `{"includeSites":true}` for the coordinates, IDs and reserves of all remaining deposits.
- `skirmish_arena` takes `{}` and starts a spectator match. All three colonies wait for agent orders. The last town center standing wins. If every army falls and depleted supplies prevent all survivors from training another soldier, the match ends in a stalemate.
- `skirmish_command` takes one order, for example `{"action":"start","colony":"jpm"}`. Colony IDs are `jpm` (JPMorgan Chase), `koxa` (Koxa Corp) and `bbs` (Billboard Source).

All three colonies share 8,700 food, 2,970 wood and 4,050 gold, separate from their starting stockpiles. Every one of the 217 trees can fall. Nothing grows back until the next match. `skirmish_state` reports the valley’s unharvested resources in `remaining` and counts uncut trees in `treesStanding`.

Villagers take up to 10 units when they finish gathering. Only deliveries reach the stockpile. As nearby sites run out, workers travel farther, switch resources and eventually return home. During war, a colony can send one available guard to a site its workers share with a rival. A threat at home takes priority.

Deer, chickens and the distant forest beyond the valley are scenery, not resources.

By default, villagers stop gathering and run to the castle when enemy troops approach or a villager takes a hit. Each villager who reaches the gate is safe inside and adds 10% to the castle’s base firing rate (15% for Billboard Source). After three seconds clear of danger, they return to work. `skirmish_state` reports `sheltered` and `fireRateBonusPercent` for each colony.

After a raid, up to two villagers repair the walls, including a breached gate. Each hammer strike restores 2 gate HP (3 for JPMorgan) up to the current age’s limit. The crew takes shelter again if enemies return and resumes gathering when repairs finish. `repairing` counts villagers working at the gate.

Dark Age defenses start at 180 gate HP and 125 range. Tower arrows deal 6 damage for JPMorgan, 8 for Koxa and 7 for Billboard Source. Each age adds 40 gate HP, 1 damage and 10 range. Advancing preserves existing damage and leaves breached gates open for villagers to rebuild. Koxa’s Knights march 10% slower than other troops. Billboard Source’s Minutemen deal 2 less damage against gates. Agents can read `advantage`, `drawback`, `maxGateHp`, `towerDamage` and `towerRange` in `skirmish_state`.

The player and agents can both command the starting colony. Use `claim` on either opponent to stop its built-in AI, then `release` to restore it. Control is shared, not exclusive to an agent. Use `villager`, `age` and `soldier` to build up. After 100 game seconds or a `horn` order, send `{"action":"attack","colony":"jpm","target":"koxa"}` or use `recall`. Rejected orders return `ok: false` and an explanation. Reloading the page resets the match.

### Direct individual units through WebMCP

Read `workers` and `troops` before ordering. IDs last for one match. An invalid selection rejects the entire order. For example, `{"colony":"jpm","action":"gather","units":["jpm-1","jpm-2"],"resource":"gold","site":"gold-3"}` sends two villagers to the central mine.

| Action | Parameters and behavior |
| --- | --- |
| `gather` | Villager `units`, `resource` (food, wood or gold), optional `site`. Deliver existing cargo first. Switch to the nearest matching site when depleted, then resume automatic duties if the resource runs out. |
| `repair`, `shelter`, `auto` | Villager `units`. Assign up to two gateposts, stay in the castle, or restore automatic duties. Explicit assignments override automatic retreat, so issue `shelter` to protect those workers. Repair crews gather while the gate is intact. |
| `move`, `patrol` | `units`, `x` (0–960) and `y` (0–560) on open ground. Move holds workers or troops without fighting. Patrol sends soldiers to defend a point. |
| `attack`, `recall` | Optional soldier `units` for a squad. Without IDs, attack sends all guards against `target` and recall brings deployed troops and wounded guards to the town center. |
| `focus`, `tower` | Set `focus` to an exposed enemy unit ID during war. Focus sends selected soldiers in pursuit. Tower prioritizes that unit within range. Omit `focus` on a tower order to clear the priority. |
| `age` | Optional `plot` from the colony’s vacant plots. The age determines which landmark is built. |

**Recall & heal** sends wounded soldiers through their own gate. Idle wounded guards return automatically. Inside the town center, soldiers cannot fight, receive orders or be targeted. Once three game seconds clear of damage, they recover 3 HP every half second. At full health they exit through the gate and resume guard duty. `skirmish_state` reports `retreat`, `heal` and then `guard` in each soldier’s `mode`, alongside `hp` and `maxHp`.

### Diplomacy

While all three towns stand, send `{"action":"ally","colony":"jpm","target":"koxa"}` to propose a pact. Built-in opponents accept immediately. A player or agent accepts by sending `ally` in return. Use `withdraw` with the same target to cancel an unanswered offer. Allies stop fighting each other and focus on the third town. When one town falls, the two survivors become rivals. `betray` breaks the pact immediately and prevents that pair from allying again this match. To launch an attack, issue `attack` separately during war.

`skirmish_state` reports each colony’s `ally`, outgoing `offer`, `betrayedBy` list and suggested `diplomaticMove`. Built-in commanders seek a pact against a leader with at least two more troops than the runner-up after 12 seconds of war. After 30 seconds of alliance, a commander with three guards and a safe town can betray an ally whose army has marched away. The local runner adds the suggested move to its available orders.

The AI decisions panel shows age advances, early declarations of war, new offensives, defensive stands, army withdrawals, alliances and betrayals. It skips routine orders and reinforcements. Each explanation is game commentary, not a quote from the model. The panel labels computer opponents as “Built-in” and agent orders as “WebMCP” unless the caller reports `choice: "model"` or `choice: "forced"` (only one option). The local runner uses `save` to report in match history that it will hold food for the Feudal Age. The game does not reserve resources.

### Watch a local AI match

Start the portfolio with `npm start`. In a second terminal at the repository root, install the optional runner and download [Qwen2.5-0.5B-Instruct](https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF) once (about 491 MB for the model). No API key or GPU is required.

```sh
npm install -g agent-browser@0.38.1
agent-browser install
npm ci --prefix arena
curl -fL https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf -o arena/qwen.gguf
```

For each match, run:

```sh
AGENT_BROWSER_HEADED=true npm start --prefix arena
```

Keep the game visible. The runner opens a dedicated Chromium session with experimental WebMCP enabled and closes it five seconds after the result. Omit `AGENT_BROWSER_HEADED` to watch the order log without a window. Set `SITE_URL` to your own HTTPS portfolio origin to play there instead. Other visitors have separate tabs and cannot see this match.

The built-in commanders estimate the force needed to bring down each hostile town using gate and town health, tower fire, guards and friendly troops already committed. Ieyasu favors neutralizing larger armies, Henry V favors damaged gates and Washington favors unguarded towns.

During peace, Ieyasu aims for ten villagers, Henry V for seven and Washington for six before recruiting troops. Each commander revises its plan every game second. Ieyasu favors upgrades over filling the last two places in a raid. Henry and Washington prioritize those recruits unless they’re already saving for Castle Age.

With at least three soldiers and no immediate threat, commanders keep saving during a march if the remaining upgrade cost fits within one recruit’s food and gold budget. Returning workers favor the resource furthest below the next order’s cost. An unsupported attack against a standing gate needs at least two troops unless the commander has no prospect of reinforcements. A breach at home can interrupt even a nearly won siege.

During a match, `skirmish_state.colonies[].plan` gives the current `objective`, proposed `target`, next `production` order, priority `resource` and a short `reason`. It is a recommendation for externally controlled colonies. The local model sees it before choosing an order. Reading state never issues commands.

The local model gets the same assessment through `skirmish_state`. `raidSize` estimates how many guards to send, `raidReason` explains the plan and `raidTarget` stays null until the commander is ready. `defending` signals an incoming raid and `recall` recommends calling troops back. The runner turns short choices into orders with specific unit IDs. It offers a subset of legal moves each turn, such as raiding either rival while leaving a guard, defending central supplies or sheltering workers. Direct WebMCP callers can specify their own units, targets and coordinates.

The log distinguishes `[model]` choices from `[only option]` orders. The model and its runtime stay out of the portfolio Docker image.

## Test

```sh
npm test
```

The test suite starts the real HTTP server against an isolated temporary SQLite database. It covers health checks, public reads, input validation, authentication, publishing, and deletion without touching the development database.

## Publishing

Authoring controls are intentionally absent from the public portfolio. After configuring an admin key, open `/admin` and sign in through the browser's authentication prompt:

- Username: `admin`
- Password: the value of `BLOG_ADMIN_KEY`

From the public portfolio, press `Alt+A` (`Option+A` on macOS) to open the admin page.

The private workspace can upload a replacement PDF résumé and publish or delete field notes. Résumé uploads replace the public file immediately and are limited to 10 MB. The workspace is marked `noindex`, omitted from public navigation, protected on the server, and served with `Cache-Control: no-store`.

You can also publish through the authenticated API:

```sh
export BLOG_ADMIN_KEY="$(openssl rand -hex 32)"
npm start

curl http://localhost:3000/api/posts \
  --request POST \
  --header "Content-Type: application/json" \
  --header "x-blog-key: $BLOG_ADMIN_KEY" \
  --data '{"title":"Post title","category":"Engineering","content":"Post body"}'
```

Reading `GET /api/posts` remains public. Creating and deleting notes requires the admin key.

## Production

Production startup fails closed when `BLOG_ADMIN_KEY` is missing:

```sh
NODE_ENV=production BLOG_ADMIN_KEY="your-generated-secret" npm start
```

The VPS deployment script reads secrets from `.env` beside `github.sh` and passes them into the container with Docker's `--env-file` option. The database and uploaded résumé are persisted in `/var/lib/john22n-iii` by default, so both survive container replacement. If the environment file is stored elsewhere, provide its path explicitly:

```sh
sudo ENV_FILE=/path/to/.env ./github.sh
```

Terminate TLS at a reverse proxy, redirect HTTP to HTTPS, and expose only ports 80 and 443. Keep port 3000 and `blog.db` private. Store the admin key in the deployment environment rather than this repository or shell history.
