// Decides what happens to the animals in place of a track or a hill, so that the fake console can run without a test. The rules are
// our own and much simpler than the real ones. They only have to react to everything that a phone can do.

const RULES = { Jog: track, Kings: hill };

export class Referee {
  #random;
  #pace;
  #rules = null;
  #last = 0;

  constructor(random, pace) {
    this.#random = random;
    this.#pace = pace;
  }

  tick(game, now) {
    if (!game.running) return void (this.#rules = null);
    if (!this.#rules) {
      this.#rules = RULES[game.minigame](game, this.#random);
      this.#last = now;
    }
    const seconds = (now - this.#last) / 1000;
    this.#last = now;
    this.#rules(seconds / this.#pace, seconds);
  }
}

/**
 * Friendless Runner. People get a coin for every second swipe and lose a life if they don't swipe for six real seconds. Computer players
 * lose theirs at random, about every 20 seconds. Whoever still runs after 40 seconds has reached the finish line.
 */
function track(game, random) {
  let time = 0;
  const seen = new Map(game.runners.map((runner) => [runner, { swipes: 0, idle: 0 }]));
  return (seconds, realSeconds) => {
    time += seconds;
    for (const [runner, own] of seen) {
      if (!runner.alive || runner.finished) continue;
      own.idle += realSeconds;
      for (; own.swipes < runner.swipes.length; own.idle = 0) if (++own.swipes % 2 === 0) game.coin(runner);
      if (time >= 40) game.finish(runner);
      else if (runner.link ? own.idle >= 6 : random() < seconds / 20) {
        own.idle = 0;
        game.stumble(runner);
      }
    }
  };
}

/**
 * Kings of the Hill. The hill goes from -1 on the left to 1 on the right. A shot with at least half of the power gets there, and lands
 * the further to the side, the further the player has pulled there. Each landing brings a coin. Tilting moves the animal, and pressing the
 * button pushes those who are near. If exactly two animals have been up there for five seconds, they win. After a minute, nobody does.
 */
function hill(game, random) {
  let time = 0;
  let together = 0;
  const places = new Map(game.runners.map((runner) => [runner, { x: 0, since: 0, presses: runner.presses }]));

  /**
   * How an animal leaves the cannon: as the player wants. The PS5 has no time limit there, but now and then, an animal leaves without a
   * shot. Here, that happens after ten seconds of waiting, so that a game goes on without a player, too.
   */
  const shot = (runner, since, seconds) => {
    if (runner.pull?.go) return runner.pull;
    const byConsole = runner.isComputer ? random() < seconds / 3 : since > 10;
    return byConsole ? { x: random() - 0.5, y: 0.3 + 0.7 * random() } : null;
  };

  return (seconds) => {
    time += seconds;
    for (const [runner, own] of places) {
      own.since += seconds;
      if (runner.place === 'cannon') {
        const aim = shot(runner, own.since, seconds);
        if (!aim) continue;
        Object.assign(own, { x: aim.x, hits: aim.y >= 0.5, since: 0 });
        game.shoot(runner);
      } else if (runner.place === 'air') {
        if (own.since < 0.9) continue;
        Object.assign(own, { since: 0, presses: runner.presses });
        if (own.hits) {
          game.land(runner);
          game.coin(runner);
        } else game.fall(runner);
      } else if (runner.place === 'hill') {
        own.x += (runner.isComputer ? 0 : runner.tilt.x) * seconds;
        const swings = runner.isComputer ? random() < seconds / 5 : runner.presses > own.presses;
        own.presses = runner.presses;
        if (swings) for (const [other, { x }] of places) if (other !== runner && other.place === 'hill' && Math.abs(x - own.x) < 0.5) places.get(other).x += x < own.x ? -0.6 : 0.6;
      }
    }
    for (const [runner, own] of places) {
      if (runner.place !== 'hill' || Math.abs(own.x) <= 1) continue;
      own.since = 0;
      game.fall(runner);
    }
    const kings = game.runners.filter((runner) => runner.place === 'hill');
    together = kings.length === 2 ? together + seconds : 0;
    if (together >= 5) game.endRound(kings);
    else if (time >= 60) game.endRound([]);
  };
}
