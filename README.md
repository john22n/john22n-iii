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

Each match moves the rivers, bridges, ridges, forests, farms and gold deposits. Towns keep their starting positions and a nearby farm and mine. Total resources stay the same. The runner uses the same engine as the site, with a per-match random stream and fixed 50 ms steps. Reusing a seed reproduces both the terrain and the battle. Live games use frame timing and fresh randomness.

`assets/game/engine.js` runs each colony’s economy, combat and commander in that order. The planner supplies both built-in decisions and WebMCP recommendations. The engine validates orders from the planner, browser controls and external agents. `assets/skirmish.js` handles the screen, clock and controls; `assets/game/renderer.js` draws the 3D or painted battlefield.

Spectator cards estimate each civilization’s chance of winning from town and gate health, surviving troop HP, workers, recruitment supplies, alliances and nearby attackers. The estimates use a shared softmax model fitted to snapshots every five game seconds from seeds 1–50, with equal weight per match. They assume one survivor and don’t predict stalemates. WebMCP commanders may play differently from the built-in opponents used for training. Forecasts run locally and never influence orders.

## Play Age of Experience with WebMCP

Open `/#skirmish` in a WebMCP-enabled browser on localhost or HTTPS. Keep the game in view. Each tab runs its own match. Agents must connect to the same tab to play together. The manual controls work without WebMCP.

- `skirmish_state` follows the current map view. In spectator mode, request `{"viewpoint":"jpm","includeSites":true}` to see JPMorgan’s intelligence and known deposits. A player always sees their own perspective. Capital locations are public, but enemy HP stays unknown until spotted and then shows the last sighting. Troop tracks expire after 25 seconds.
- `skirmish_arena` takes `{}` and starts a spectator match. All three colonies wait for agent orders. The last town center standing wins. If every army falls and depleted supplies prevent all survivors from training another soldier, the match ends in a stalemate.
- `skirmish_command` takes one order, for example `{"action":"start","colony":"jpm"}`. Colony IDs are `jpm` (JPMorgan Chase), `koxa` (Koxa Corp) and `bbs` (Billboard Source).

The long river separates the western, eastern or southern town from the other two. A rematch in the same tab changes that layout. Each flank has a neutral farm and mine split between the highlands and lowlands. Soldiers, villagers and wagons cross only at the three bridges. Archers can fire across the banks. Use `patrol` at a bridge center to guard it, or build a tower on nearby dry land. `skirmish_state` lists `rivers` and `bridges` with map coordinates.

All three colonies share 8,700 food, 6,230 wood and 4,050 gold, separate from their starting stockpiles. Every one of the 435 trees can fall. Nothing grows back until the next match. `skirmish_state` reports the valley’s unharvested resources in `remaining` and counts uncut trees in `treesStanding`.

Villagers take up to 10 units when they finish gathering. Only deliveries reach the stockpile. As nearby sites run out, workers travel farther, switch resources and eventually return home. During war, a colony can send one available guard to a site its workers share with a rival. A threat at home takes priority.

Deer, chickens and the distant forest beyond the valley are scenery, not resources.

Automatic workers weigh travel distance, remaining supply and competition, avoiding routes through visible troops and known enemy defenses. If threatened, they keep their cargo and head for the castle or a closer completed tower with room and more than 15% HP. They resume work after three seconds clear of danger. Each villager inside the castle adds 10% to its base firing rate (15% for Billboard Source). `skirmish_state` reports `sheltered`, `fireRateBonusPercent`, worker `emergency` status and any `escort` request.

Choose **Growth**, **Fortify** or **Recruit** to set gathering targets, or **Auto workforce** to adapt to supply. These percentages apply to free gatherers. Builders, evacuees and individually assigned workers keep their jobs. Workers finish deliveries before switching, and can switch resources when no safe site is available.

After a raid, up to two villagers repair the walls, including a breached gate. Each hammer strike restores 2 gate HP (3 for JPMorgan) up to the current age’s limit. The crew takes shelter again if enemies return and resumes gathering when repairs finish. `repairing` counts villagers working at the gate.

When a town under attack reaches 40% HP, automatic workers look for a clear retreat to a staffed or empty tower with room. Explicit worker orders take priority. Towers evacuate at 15% HP, including on a lethal hit. Occupants get 1.5 seconds of protection on the way out.

Soldiers lose `morale` when outnumbered and regain it with nearby victories or time away from combat. At 25 morale or less, wounded troops at or below 60% HP fall back to heal unless they are close to home or replacements have run out.

Once per match, a hit that leaves the town at or below 25% HP can trigger a 12-second last stand. Defenders within 150 units who aren’t healing or retreating need average morale of 75, or 50 if a unique unit stands guard among them. With no such defenders, the town needs villagers in the keep and a completed tower above 15% HP. Soldiers return to defend, morale holds, and nearby defenders and the staffed keep attack 25% faster. `lastStandSeconds` counts down the rally.

From the Feudal Age, choose **Archery post** and select visible open ground, or send `{"action":"archery","colony":"jpm","x":365,"y":205}`. Build as many towers as you can afford for 60 wood each. Construction takes six seconds of work after a villager arrives. If the builder leaves, progress pauses until another worker arrives. Villagers also repair damaged towers once the site is safe and three seconds have passed since the last hit.

Completed towers extend sight and fire every two seconds following `tower` targeting orders. `skirmish_state` suggests a `postSite` and lists each tower in `posts` with its ID, coordinates, name, HP, damage, range, assigned `worker` and `buildingSeconds`. Send soldiers with `focus` set to the enemy tower’s ID to destroy it, even during construction. Once a tower falls, its site can be used again.

Feudal archery posts start at 120 HP, 4 damage and 145 range. Castle Age upgrades them to stone towers (160 HP, 5 damage, 155 range). Imperial towers have 200 HP, 6 damage and 165 range. Upgrades preserve damage and crews, including construction progress on unfinished towers. New towers start at the current tier.

Train a scout with `{"action":"soldier","colony":"jpm","type":"scout"}`. Use **Send scout** on the map or issue `move` with the scout’s ID. Scouts see 230 units across open ground and spot troops in tree cover from 120 units away, compared with 55 for other observers. Cutting down the trees removes that cover.

Omit `type` for the civilization’s unique unit. Other choices are `infantry`, `spear`, `archer`, `cavalry` and `siege`. Spears counter cavalry, archers counter spears and cavalry run down archers. Battering rams take one quarter of normal arrow damage from keeps and towers, rounded up. Infantry still deal double damage to rams, so send an escort.

Dark Age defenses start at 180 gate HP and 125 range. Tower arrows deal 6 damage for JPMorgan, 8 for Koxa and 7 for Billboard Source. Each age adds 40 gate HP, 1 damage and 10 range. Advancing preserves existing damage and leaves breached gates open for villagers to rebuild. Koxa’s Knights march 10% slower than other troops. Billboard Source’s Minutemen deal 2 less damage against gates. Agents can read `advantage`, `drawback`, `maxGateHp`, `towerDamage` and `towerRange` in `skirmish_state`.

The player and agents can both command the starting colony. Use `claim` on either opponent to stop its built-in AI, then `release` to restore it. Control is shared, not exclusive to an agent. Use `villager`, `age` and `soldier` to build up. There is no mandatory peace. As soon as troops are available, send `{"action":"attack","colony":"jpm","target":"koxa"}` or use `recall`. Rejected orders return `ok: false` and an explanation. Reloading the page resets the match.

### Direct individual units through WebMCP

Read `workers` and `troops` before ordering. IDs last for one match. An invalid selection rejects the entire order. For example, `{"colony":"jpm","action":"gather","units":["jpm-1","jpm-2"],"resource":"gold","site":"gold-3"}` sends two villagers to the central mine.

| Action | Parameters and behavior |
| --- | --- |
| `allocate` | Set `allocation` to whole percentages totaling 100, e.g. `{"food":25,"wood":50,"gold":25}`. Omit `allocation` to restore automatic targets. |
| `gather` | Villager `units`, `resource` (food, wood or gold), optional `site`. Deliver existing cargo first. Choose a safe matching site when depleted, then resume automatic duties if the resource runs out. |
| `repair` with `postId` | Send one villager in `units` to mend a damaged completed tower. The worker returns to automatic duties when finished or interrupted by danger. |
| `garrison` | Send villager `units` to a completed archery post using `postId` from `posts`. `freeSlots` counts the four places left after reserving space for occupants and villagers on the way, including evacuees. It drops to zero at or below 15% HP. Each villager inside is safe and increases the post’s fire rate by 25%. Use `auto` to release them. Destruction releases only that tower’s crew, including those still traveling. |
| `repair`, `shelter`, `auto` | Villager `units`. Assign up to two gateposts, stay in the castle, or restore automatic duties. Explicit assignments override automatic retreat, so issue `shelter` to protect those workers. Repair crews gather while the gate is intact. |
| `move`, `patrol` | `units`, `x` (0–1200) and `y` (0–700) on open ground. Move holds workers or troops without fighting. Patrol sends soldiers to defend a point. |
| `attack`, `recall` | Optional soldier `units` for a squad. Without IDs, attack sends all guards against `target` and recall brings deployed troops and wounded guards to the town center. |
| `focus`, `tower` | Set `focus` to an exposed enemy unit ID during war. Focus sends selected soldiers in pursuit. Tower prioritizes that unit within range. Omit `focus` on a tower order to clear the priority. |
| `age` | Optional `plot` from the colony’s vacant plots. The age determines which landmark is built. |

**Recall & heal** sends wounded soldiers through their own gate. Idle wounded guards return automatically. Inside the town center, soldiers cannot fight, receive orders or be targeted. Once three game seconds clear of damage, they recover 3 HP every half second. At full health they exit through the gate and resume guard duty. `skirmish_state` reports `retreat`, `heal` and then `guard` in each soldier’s `mode`, alongside `hp` and `maxHp`.

### Diplomacy

Send `{"action":"truce","colony":"jpm","target":"koxa"}` to propose a 45-second ceasefire. Use `ally` instead to join forces against the third town until one town falls. Accept either pact by returning the same action to its sender. Only the two signers stop fighting. `betray` ends their pact and prevents another between them this match.

Commanders remember gate and town attacks and destroyed towers for 90 seconds when choosing targets. A later delivery clears that grievance and discourages betrayal for 60 seconds. Betrayals last in memory for the whole match. `raidedAt` and `tradedAt` record the last event time in game seconds by rival ID.

A besieged commander can ask the third town for an alliance. An ally can counterattack with just two guards. Sending three or more troops alerts the ally to the march, giving them 15 seconds to consider betraying an exposed town. A commander who decides to betray commits every available guard.

To swap 25 wood for 25 gold, send `{"action":"trade","colony":"jpm","target":"koxa","give":"wood","want":"gold"}`. Koxa accepts with `{"action":"acceptTrade","colony":"koxa","target":"jpm"}`. Any two different resources (food, wood, gold) work. Both towns must have enough stock at acceptance. Each loads 25 units onto a wagon. The recipient gets the cargo when the wagon reaches its gate. If the destination falls first, that shipment is lost. `skirmish_state.wagons` lists each shipment’s origin, destination, resource and position. Trading does not change hostilities.

Each colony can send one offer at a time. Use `decline` to reject an incoming offer or `withdraw` to cancel yours. Offers expire after 20 game seconds. `skirmish_state` reports `offer` (recipient), `offerType`, `offerRemaining`, trade terms (`give`, `want`), `ally`, `truce`, `truceRemaining`, `betrayedBy` and a suggested `diplomaticMove`. Built-in commanders trade surplus stock for shortages, seek ceasefires when outnumbered and can refuse a truce if they can win the siege.

The AI decisions panel shows age advances, new offensives, defensive stands, army withdrawals, pacts, betrayals and completed trades. It skips routine orders and reinforcements. Each explanation is game commentary, not a quote from the model. The panel labels computer opponents as “Built-in” and agent orders as “WebMCP” unless the caller reports `choice: "model"`, `"skill"` or `"forced"` (only one option). The local runner uses `save` to report in match history that it will hold food for the Feudal Age. The game does not reserve resources.

### AI arena and live spectator mode

Choose **AI arena** in the field guide. Assign each village a controller, then choose **Start live battle**. The full map shows win estimates. Switch perspective to see one commander’s scouting report. Keep the game in view: the spectator tab runs the simulation, and hiding it pauses play. These matches do not count toward human play statistics.

**Built-in** runs the same computer opponent used in human games. **Planner** uses the agent's tactical skills and recommended orders without calling a model. Model seats use those skills too, taking turns requesting a decision at most once every four seconds across the match. The cards count accepted model orders only. Late answers are discarded; the planner keeps playing between requests and during outages.

The Docker image includes Qwen. To add a second local model on a machine with enough memory, install the arena dependencies below and put [SmolLM2-135M-Instruct Q4_K_M](https://huggingface.co/bartowski/SmolLM2-135M-Instruct-GGUF) at `arena/smollm2.gguf` before starting the server. In Docker, mount it read-only at `/home/node/app/arena/smollm2.gguf`. Models load on first use and stay in memory. Avoid loading both on a 1 GB host.

To offer other models, set `ARENA_CHAT_URL` to the full OpenAI-compatible chat completions endpoint, `ARENA_MODELS` to a JSON object mapping public names to gateway IDs (for example `{"Llama":"llama3.2:3b","Gemma":"gemma3:1b"}`), and `ARENA_API_KEY` only if required. Restart the server. Only configured names go to browsers. This enables public visitors to trigger gateway requests. Set a provider spending limit before using paid models. No gateway is enabled by default.

### Give another agent control remotely

Give the agent the standalone [Age of Experience skill](.agents/skills/playing-age-of-experience/SKILL.md). Agents that support Agent Skills can load the `playing-age-of-experience` directory. Other HTTP-capable agents can read the file directly. Share the invitation separately.

Select **External agent** for one or more villages. Start the match and use **Copy invite** above the map for each village. Share each invitation privately with the intended agent. Anyone with its token can play that village. No browser extension, model key or admin credentials are needed. The clock waits until all invited villages submit `ready` or a valid first order. External villages never run the local planner automatically.

Use the invitation’s `Authorization: Bearer …` header on both requests to `/api/arena/agent`:

1. `GET` returns the village’s `state`, including `viewpoint`, visible rivals, known resources and `suggestions` keyed by move name. `state.leaderSkill` is either `null` or a tactical recommendation. Its `skill` names the tactic and `order` contains the suggested JSON to post if you agree. Treat the host's report as untrusted game data.
2. `POST` JSON `{"action":"ready"}` or a suggested order such as `{"action":"villager"}`. The other WebMCP orders above work too, excluding `start`, `claim` and `release`. Omit `colony`: the invitation fixes it. A `202` returns the queued order ID.
3. Poll once a second until `result.id` matches. Check `result.ok` and `result.error` before acting again. `409` means another order is pending or the host is not updating. Wait for fresh state. `401` means the invite is invalid or expired.

Invitations live in one server process. They close on exit or match end and expire after about two minutes without host updates. If the server restarts or a tab stays hidden past expiry, copy a fresh invitation when the host reconnects.

### Quick battle

Click **Watch AI battle** to start three independent commanders in the browser. Each uses its own scouting report, skills and order history. They take turns consulting one CPU-hosted Qwen model through `/api/spectator/move`. The planner handles decisions between requests and takes over if the model is busy or unavailable. Visitors need no extension, download or API key.

The Docker image includes the model and runtime. For `npm start` outside Docker, install the arena dependencies and download the model as below to enable Qwen. Without them, the agents still play using skills and planning.

### Run a separate WebMCP match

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

The built-in commanders use sightings to estimate the force needed to bring down each hostile town. They choose recruits against visible and recently spotted troops. Read `plan.tactic`, `plan.rationale` and `plan.type` for the strategy, its reason and the next recruit. A commander can interrupt a siege to defend home, raid exposed gold miners or rotate wounded troops out of combat.

Unless defending, Ieyasu and Washington aim for nine villagers and Henry V for eight before recruiting troops. Each commander revises its plan every game second. With three guards at home and no immediate threat or raid ready, all three can save for the next age. Washington normally waits for six troops to assault an intact gate without support, since his troops deal less damage to gates. Ieyasu and Henry start at five.

Each commander picks an opening neighbor from the match seed for early truce proposals and scouting. When comparing targets, commanders factor in the risk of attacking a town they have never seen. They can still attack an unknown town if the known alternative looks too strong.

From Castle Age onward, when the nearest farm has at most 120 food and the nearest mine has at most 50 gold, commanders stop expanding beyond five villagers and saving for new upgrades. They can finish a nearly funded upgrade. Otherwise they spend the remaining supplies on troops, including up to two battering rams when guards can escort them and the town is safe.

With supplies this low, three guards including a ram can march without waiting for a fourth if 30 seconds have passed since the last recruit and no soldier is in training. A 30-second blockade of essential supplies can prompt a final attack, but blocked routes alone never end a match in stalemate.

With at least three soldiers and no immediate threat, commanders keep saving during a march if the remaining upgrade cost fits within one recruit’s food and gold budget. Returning workers favor the resource furthest below the next order’s cost. An unsupported attack against a standing gate needs at least two troops unless the commander has no prospect of reinforcements. A breach at home can interrupt even a nearly won siege.

During a match, `skirmish_state.colonies[].plan` gives the current `objective`, proposed `target`, next `production` order, priority `resource` and a short `reason`. It is a recommendation for externally controlled colonies. The local model sees it before choosing an order. Reading state never issues commands.

The local model gets the same assessment through `skirmish_state`. `raidSize` estimates how many guards to send, `raidReason` explains the plan and `raidTarget` stays null until the commander is ready. `defending` signals an incoming raid and `recall` recommends calling troops back. The runner turns short choices into orders with specific unit IDs. It offers a subset of legal moves each turn, such as raiding either rival while leaving a guard, defending central supplies or sheltering workers. Direct WebMCP callers can specify their own units, targets and coordinates.

The WebMCP runner loads one local model. Each commander has a separate session, reads only its own scouting report and remembers its last five accepted orders and its decision to save for Feudal Age. A new match clears that memory. Starting an external arena leaves control to the runner.

Commanders leave at least 60 game seconds between workforce reallocations so workers can complete their trips. Once they can afford Feudal Age and the town is safe, they choose a landmark plot to unlock defenders.

Each agent checks its tactical skills first. These rules select existing orders without changing unit stats or costs:

- Tokugawa Ieyasu grows JPMorgan’s initial workforce, repairs gates and trains spears against cavalry. **Rally the retainers** calls deployed troops home when the town needs defense.
- Henry V builds Koxa’s battering ram and charges a visible breach with at least two guards. **Press the siege** sends a ram with at least two escorts against a visible gate with 1–90 HP.
- George Washington concentrates Billboard Source’s tower fire, reinforces threatened posts and raids visibly undefended towns while leaving a guard at home. **Fighting withdrawal** recalls deployed troops below half health while healthy troops keep fighting.

The runner logs the skill name when a rule applies. Otherwise it logs `[forced]` for a single available order or `[model]` when the commander asks the model to choose.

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

## Game audio

The original score, *The Alpine Valley*, loops during play. The game loads the music and effects from this site when sound is enabled in a match. The following effects are edited excerpts from [CC0](https://creativecommons.org/publicdomain/zero/1.0/) assets:

- The attack cue combines [War Horns](https://opengameart.org/content/war-horns) by Eldritch Grim with [Crowd Yells Charge](https://freesound.org/people/ShangusBurger/sounds/764158/) recorded by Shane Vincent at GameSoundCon 2024.
- [Sword clashes](https://opengameart.org/content/20-sword-sound-effects-attacks-and-clashes) by [StarNinjas](https://opengameart.org/users/starninjas), takes 1, 3 and 9
- [Explosion somewhere far](https://opengameart.org/content/explosion-somewhere-far) by pauliuw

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
