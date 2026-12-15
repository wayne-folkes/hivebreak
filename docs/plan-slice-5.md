# Slice 5 plan: sector 4, the Hive Queen, a rival boss and two ships

Started on 2026-12-14.

Goal: more game to play. A fourth sector goes in after the Hive Heart, with new aliens, a new
hazard and a new formation trick, and it ends in a new final boss, the Hive Queen. A rival boss,
the Hive Wyrm, can take the Hive Mind's place at the end of sector 2, so runs differ in more than
their upgrades. Two new ships, each with a trait no other ship has. Everything stays in the
browser, with no backend and no cost.

Decided with you on 2026-12-14:
- **Levels and bosses: both.** Sector 4 (waves 16-20) with a new final boss, plus a rival boss
  that can replace an earlier sector's boss. The run becomes 20 waves.
- **Ships:** two, with unique traits.
- **Blender:** this Mac is Intel, and Blender 5.x has no Intel build, so models are built with
  Blender 4.5 LTS. It rebuilds every existing model exactly (same sizes, triangles and nodes), so
  the scripts needed no changes.

It ships as **two releases**, as slice 4 did:

- **5a, sector 4 and the ships:** waves 16-19, two new aliens, resin walls, reinforcements, the
  sector's look and music, the Arc and the Siege. For the length of 5a the run ends after wave 19.
- **5b, the Hive Queen, the Hive Wyrm and Boss Rush:** the Queen at wave 20, the Wyrm as the Hive
  Mind's rival, their music, Boss Rush with five bosses, and the terminal version catching up.

Not in this slice: the online leaderboard, local co-op.

## Done means

- 5a: sector 4 opens with its banner after the Hive Heart; each new alien, the walls and the
  reinforcements play as designed and read clearly on a phone; the sector has its own colours and
  track; the Arc and the Siege fly as designed and unlock from their milestones; the bot still
  wins with spare lives.
- 5b: the Queen fights in three phases and her music follows them; the Wyrm replaces the Hive
  Mind in about half of the runs once unlocked; Boss Rush plays all five bosses with its records
  showing how many were beaten; the terminal version plays sector 4 and both bosses.
- Both: tests, typecheck and build pass; CI is green.

## Draft content (to be tuned in the work)

### Sector 4: "The Queen's court"

Royal violet and pearl on deep indigo, after sector 3's acid green and gold. Aliens keep sector 3's
armour (one extra hit point each).

| Wave | What's new |
|---|---|
| 16 | **Eggs** in a dense formation. |
| 17 | **Stingers**, and the first **reinforcements**. |
| 18 | **Resin walls** squeeze the ship's row; eggs and Stingers together. |
| 19 | Everything: walls, reinforcements, eggs, Stingers, the weave. |
| 20 | The **Hive Queen** (5b). |

### New aliens

| Alien | HP | Behaviour |
|---|---|---|
| Egg | 2 | Sits in the formation and hatches after about 8 s into a Diver that dives at once. It cracks for the last 2 s, so you can see which to shoot first. |
| Stinger | 2 | Every few seconds it takes aim: a thin line marks where it will fire, for just under a second, then a fast bolt flies along it. The aim is fixed when the line appears, so a step aside dodges it. |

### Hazard and formation trick

- **Resin walls:** one side of the ship's row, or both, is marked for a second, then resin grows
  in from the wall, holds for 3 s and recedes. It pushes the ship out, so you have less room to
  dodge. Walls never hurt.
- **Reinforcements:** when the formation is down to half, a fresh row flies in from the top and
  docks above it, once per wave.

### Ships

| Ship | Trait | Trade-off | Unlock |
|---|---|---|---|
| **Arc** | Every hit sparks to a nearby alien (a built-in Chain Spark, which stacks with the upgrade). | Fires 20% slower. | *Heartbreaker:* defeat the Hive Heart. |
| **Siege** | Heavy bolts: two damage each, and they tunnel through bunkers. | Fires 75% slower, and its bolts fly a little slower. | *Demolisher:* destroy 1,000 aliens in total. |

### The Hive Queen (5b, wave 20)

The hive's ruler, guarded by two great wings.

| Phase | Starts at | What happens |
|---|---|---|
| 1 | Full health | Her wings shield her. She glides side to side, each wing fires fans of shots, and she lays eggs that drift down and hatch into Divers unless shot. |
| 2 | Both wings cut | **Mirror court:** she splits into three images that trade places every few seconds. Only the real one can be hurt; a shot that meets a false image shimmers and is spent. |
| 3 | Below 1/3 health | The images merge. She comes lower, sprays a turning fan of shots and lays eggs faster. |

### The Hive Wyrm (5b, rival at wave 10)

A segmented worm that snakes across the top of the field. Once you have beaten the Hive Mind
(*Mind breaker*), each run has an even chance of meeting the Wyrm at wave 10 instead.

| Phase | Starts at | What happens |
|---|---|---|
| 1 | Full health | It snakes in a figure eight. Its coils fire down now and then; shoot them off to shorten it. The head is the weak point. |
| 2 | Below 1/2 health | It dives: the ship's spot is marked, then the head swoops down to the ship's row and back, its coils chewing through the bunkers. |
| 3 | Below 1/4 health | Faster, dives more often, and the remaining coils fire spreads. |

### Boss Rush

- Plays all five bosses in order: Brood Mother, Hive Mind, Hive Wyrm, Hive Heart, Hive Queen, with a
  pick and fresh bunkers between them.
- Records show bosses beaten out of five; older entries keep their out-of-three count.

### Knock-on changes

- A normal run is 20 waves, so "win a run" gets harder. Players who have already won keep their
  milestones and Boss Rush.
- The bot and the title-screen autopilot learn to stand clear of Stinger lines and walls well enough
  to look good.
