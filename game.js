(() => {
  "use strict";

  const WIDTH = 960;
  const HEIGHT = 540;
  const WORLD_WIDTH = 3300;
  const PLAYER_WIDTH = 25;
  const PLAYER_HEIGHT = 34;
  const GROUND_Y = 430;
  const ACTIONS = 6;
  const OBSERVATIONS = 15;
  const STORAGE_KEY = "trailblazer-ppo-v4";
  const CURRICULUM_VERSION = 3;

  const platforms = [
    { left: 0, right: 360, top: GROUND_Y },
    { left: 500, right: 615, top: 365 },
    { left: 615, right: 835, top: GROUND_Y },
    { left: 960, right: 1080, top: 350 },
    { left: 1080, right: 1300, top: GROUND_Y },
    { left: 1435, right: 1540, top: 375 },
    { left: 1555, right: 1665, top: 330 },
    { left: 1665, right: 1900, top: GROUND_Y },
    { left: 2035, right: 2145, top: 360 },
    { left: 2145, right: 2360, top: GROUND_Y },
    { left: 2495, right: 2605, top: 350 },
    { left: 2605, right: 2820, top: GROUND_Y },
    { left: 2955, right: 3070, top: 365 },
    { left: 3070, right: WORLD_WIDTH, top: GROUND_Y },
  ];

  const sentries = [
    { left: 680, right: 790, top: GROUND_Y, radius: 12, period: 150, phase: 0.4 },
    { left: 1120, right: 1260, top: GROUND_Y, radius: 12, period: 185, phase: 2.2 },
    { left: 1575, right: 1638, top: 330, radius: 11, period: 115, phase: 0.8 },
    { left: 1720, right: 1850, top: GROUND_Y, radius: 12, period: 175, phase: 3.1 },
    { left: 2180, right: 2310, top: GROUND_Y, radius: 12, period: 160, phase: 1.4 },
    { left: 2650, right: 2780, top: GROUND_Y, radius: 12, period: 195, phase: 4.1 },
    { left: 3095, right: 3180, top: GROUND_Y, radius: 12, period: 135, phase: 2.8 },
  ];

  const curriculum = [
    { name: "Run-up", goalX: 360, sentryCount: 0 },
    { name: "First jump", goalX: 615, sentryCount: 0, firstGap: 80 },
    { name: "Double jump", goalX: 1300, sentryCount: 0 },
    { name: "Third jump", goalX: 1900, sentryCount: 0, thirdGap: 80 },
    { name: "Gap stretch", goalX: 1900, sentryCount: 0 },
    { name: "First sentry", goalX: 1900, sentryCount: 1 },
    { name: "Second sentry", goalX: 2360, sentryCount: 2 },
    { name: "Hazard chain", goalX: 2820, sentryCount: 4 },
    { name: "Full course", goalX: WORLD_WIDTH - 56, sentryCount: sentries.length },
  ];

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const randomIndex = (length) => Math.floor(Math.random() * length);

  class PlatformEnvironment {
    constructor(stage = curriculum.length - 1) {
      this.falls = 0;
      this.setCurriculumStage(stage);
    }

    setCurriculumStage(stage) {
      this.curriculumStage = clamp(Math.trunc(stage), 0, curriculum.length - 1);
      const currentStage = curriculum[this.curriculumStage];
      this.goalX = currentStage.goalX;
      this.sentryCount = currentStage.sentryCount;
      this.platforms = platforms.map((platform) => ({ ...platform }));
      if (currentStage.firstGap) {
        this.platforms[0].right = this.platforms[1].left - currentStage.firstGap;
      }
      if (currentStage.thirdGap) {
        this.platforms[4].right = this.platforms[5].left - currentStage.thirdGap;
      }
      this.gaps = this.platforms.slice(0, -1).flatMap((platform, index) => {
        const next = this.platforms[index + 1];
        return next.left > platform.right ? [{ left: platform.right, right: next.left }] : [];
      });
      return this.reset();
    }

    reset() {
      this.player = { x: 54, y: GROUND_Y - PLAYER_HEIGHT, vx: 0, vy: 0, grounded: true };
      this.steps = 0;
      this.bestProgress = 0;
      this.finished = false;
      return this.observe();
    }

    getSentries() {
      return sentries.slice(0, this.sentryCount).map((sentry) => {
        const midpoint = (sentry.left + sentry.right) / 2;
        const amplitude = (sentry.right - sentry.left) / 2 - sentry.radius;
        const angle = (this.steps / sentry.period) * Math.PI * 2 + sentry.phase;
        return {
          x: midpoint + amplitude * Math.sin(angle),
          y: sentry.top - 8,
          vx: amplitude * (Math.PI * 2 / sentry.period) * Math.cos(angle),
          radius: sentry.radius,
        };
      });
    }

    observe() {
      const player = this.player;
      const center = player.x + PLAYER_WIDTH / 2;
      let currentIndex = this.platforms.findIndex((platform) => center >= platform.left && center <= platform.right);
      if (currentIndex < 0) {
        currentIndex = 0;
        for (let i = 0; i < this.platforms.length; i += 1) {
          if (this.platforms[i].right < center) currentIndex = i;
        }
      }

      let nextIndex = currentIndex + 1;
      while (nextIndex < this.platforms.length && this.platforms[nextIndex].right <= player.x + 2) nextIndex += 1;
      const current = this.platforms[currentIndex];
      const next = this.platforms[Math.min(nextIndex, this.platforms.length - 1)];
      const nextDistance = nextIndex >= this.platforms.length ? WORLD_WIDTH - player.x : next.left - player.x;
      const progress = clamp(player.x / (WORLD_WIDTH - PLAYER_WIDTH), 0, 1);
      const nearestSentry = this.getSentries().reduce((nearest, sentry) =>
        !nearest || Math.abs(sentry.x - center) < Math.abs(nearest.x - center) ? sentry : nearest,
      null);

      return [
        progress,
        clamp((GROUND_Y - player.y) / 220, -1, 1),
        clamp(player.vx / 4.4, -1, 1),
        clamp(player.vy / 12, -1, 1),
        player.grounded ? 1 : 0,
        clamp(nextDistance / 300, -1, 1),
        clamp((current.top - next.top) / 150, -1, 1),
        clamp((next.right - next.left) / 250, 0, 1),
        clamp((current.right - player.x) / 200, -1, 1),
        clamp((WORLD_WIDTH - player.x) / WORLD_WIDTH, 0, 1),
        this.curriculumStage / (curriculum.length - 1),
        clamp((this.goalX - player.x) / WORLD_WIDTH, 0, 1),
        nearestSentry ? clamp((nearestSentry.x - center) / 250, -1, 1) : 1,
        nearestSentry ? clamp((player.y + PLAYER_HEIGHT / 2 - nearestSentry.y) / 150, -1, 1) : 0,
        nearestSentry ? clamp(nearestSentry.vx / 3.5, -1, 1) : 0,
      ];
    }

    step(action) {
      const player = this.player;
      const previousX = player.x;
      const wasGrounded = player.grounded;
      const oldBottom = player.y + PLAYER_HEIGHT;
      const direction = action === 1 || action === 4 ? -1 : action === 2 || action === 3 ? 1 : 0;
      const jump = action === 3 || action === 4 || action === 5;

      if (direction) {
        player.vx = clamp(player.vx + direction * 0.55, -4.4, 4.4);
      } else {
        player.vx *= 0.78;
        if (Math.abs(player.vx) < 0.08) player.vx = 0;
      }
      if (jump && player.grounded) {
        player.vy = -11.4;
        player.grounded = false;
      }

      player.x = clamp(player.x + player.vx, 0, WORLD_WIDTH - PLAYER_WIDTH);
      player.vy = Math.min(player.vy + 0.55, 12);
      player.y += player.vy;
      player.grounded = false;

      const newBottom = player.y + PLAYER_HEIGHT;
      if (player.vy >= 0) {
        for (const platform of this.platforms) {
          const overlapsX = player.x + PLAYER_WIDTH > platform.left && player.x < platform.right;
          if (overlapsX && oldBottom <= platform.top && newBottom >= platform.top) {
            player.y = platform.top - PLAYER_HEIGHT;
            player.vy = 0;
            player.grounded = true;
            break;
          }
        }
      }
      const landed = !wasGrounded && player.grounded;

      this.steps += 1;
      this.bestProgress = Math.max(this.bestProgress, player.x / WORLD_WIDTH);
      let reward = (player.x - previousX) * 0.035 - 0.004 + (landed ? 0.08 : 0);
      let done = false;
      let outcome = "";

      const sentryHit = this.getSentries().some((sentry) =>
        player.x < sentry.x + sentry.radius
        && player.x + PLAYER_WIDTH > sentry.x - sentry.radius
        && player.y < sentry.y + sentry.radius
        && player.y + PLAYER_HEIGHT > sentry.y - sentry.radius,
      );
      if (player.x + PLAYER_WIDTH >= this.goalX) {
        reward += 12;
        done = true;
        outcome = "finished";
        this.finished = true;
      } else if (sentryHit) {
        reward -= 3.2;
        done = true;
        outcome = "hit";
        this.falls += 1;
      } else if (player.y > HEIGHT + 40 || this.steps >= 1200) {
        reward -= 2.5;
        done = true;
        outcome = "fell";
        this.falls += 1;
      }

      return { observation: this.observe(), reward, done, outcome };
    }
  }

  class ActorCritic {
    constructor() {
      this.w1 = this.matrix(32, OBSERVATIONS);
      this.b1 = new Float32Array(32);
      this.w2 = this.matrix(32, 32);
      this.b2 = new Float32Array(32);
      this.wp = this.matrix(ACTIONS, 32);
      this.bp = new Float32Array(ACTIONS);
      this.wv = this.matrix(1, 32);
      this.bv = new Float32Array(1);
      this.m = {};
      this.v = {};
      this.updateCount = 0;
    }

    matrix(rows, columns) {
      const scale = Math.sqrt(2 / columns);
      return Array.from({ length: rows }, () =>
        Float32Array.from({ length: columns }, () => (Math.random() * 2 - 1) * scale),
      );
    }

    forward(input) {
      const z1 = new Float32Array(32);
      const h1 = new Float32Array(32);
      const z2 = new Float32Array(32);
      const h2 = new Float32Array(32);
      for (let i = 0; i < 32; i += 1) {
        let sum = this.b1[i];
        for (let j = 0; j < OBSERVATIONS; j += 1) sum += this.w1[i][j] * input[j];
        z1[i] = sum;
        h1[i] = Math.max(0, sum);
      }
      for (let i = 0; i < 32; i += 1) {
        let sum = this.b2[i];
        for (let j = 0; j < 32; j += 1) sum += this.w2[i][j] * h1[j];
        z2[i] = sum;
        h2[i] = Math.max(0, sum);
      }
      const logits = new Float32Array(ACTIONS);
      let maxLogit = -Infinity;
      for (let i = 0; i < ACTIONS; i += 1) {
        let sum = this.bp[i];
        for (let j = 0; j < 32; j += 1) sum += this.wp[i][j] * h2[j];
        logits[i] = sum;
        maxLogit = Math.max(maxLogit, sum);
      }
      const probabilities = new Float32Array(ACTIONS);
      let total = 0;
      for (let i = 0; i < ACTIONS; i += 1) {
        probabilities[i] = Math.exp(logits[i] - maxLogit);
        total += probabilities[i];
      }
      for (let i = 0; i < ACTIONS; i += 1) probabilities[i] /= total;
      let value = this.bv[0];
      for (let j = 0; j < 32; j += 1) value += this.wv[0][j] * h2[j];
      return { z1, h1, z2, h2, probabilities, value };
    }

    choose(observation, sample = true) {
      const { probabilities } = this.forward(observation);
      if (!sample) return probabilities.indexOf(Math.max(...probabilities));
      let draw = Math.random();
      for (let i = 0; i < ACTIONS; i += 1) {
        draw -= probabilities[i];
        if (draw <= 0) return i;
      }
      return ACTIONS - 1;
    }

    train(samples, learningRate = 0.0003) {
      const parameters = [
        ["w1", this.w1], ["b1", this.b1],
        ["w2", this.w2], ["b2", this.b2],
        ["wp", this.wp], ["bp", this.bp],
        ["wv", this.wv], ["bv", this.bv],
      ];
      const gradients = {};
      for (const [name, parameter] of parameters) {
        gradients[name] = Array.isArray(parameter)
          ? parameter.map((row) => new Float32Array(row.length))
          : new Float32Array(parameter.length);
      }

      const batchScale = 1 / samples.length;
      let approximateKl = 0;
      for (const sample of samples) {
        const { z1, h1, z2, h2, probabilities, value } = this.forward(sample.observation);
        const logProbability = Math.log(Math.max(probabilities[sample.action], 1e-8));
        const logRatio = logProbability - sample.oldLogProbability;
        const ratio = Math.exp(clamp(logRatio, -10, 10));
        approximateKl += ratio - 1 - logRatio;
        const clipped = clamp(ratio, 0.8, 1.2);
        const adv = sample.advantage;
        const policyActive = !((adv >= 0 && ratio > clipped) || (adv < 0 && ratio < clipped));
        const logitGradient = new Float32Array(ACTIONS);
        let entropy = 0;
        for (let i = 0; i < ACTIONS; i += 1) {
          const probability = Math.max(probabilities[i], 1e-8);
          entropy -= probability * Math.log(probability);
        }
        for (let i = 0; i < ACTIONS; i += 1) {
          const probability = probabilities[i];
          const logProbabilityDerivative = (i === sample.action ? 1 : 0) - probability;
          const policyGradient = policyActive
            ? -adv * ratio * logProbabilityDerivative
            : 0;
          const entropyGradient = 0.01 * probability * (Math.log(Math.max(probability, 1e-8)) + entropy);
          logitGradient[i] = (policyGradient + entropyGradient) * batchScale;
        }
        const valueGradient = (value - sample.returnValue) * 0.5 * batchScale;
        const hidden2Gradient = new Float32Array(32);

        for (let i = 0; i < ACTIONS; i += 1) {
          gradients.bp[i] += logitGradient[i];
          for (let j = 0; j < 32; j += 1) {
            gradients.wp[i][j] += logitGradient[i] * h2[j];
            hidden2Gradient[j] += this.wp[i][j] * logitGradient[i];
          }
        }
        gradients.bv[0] += valueGradient;
        for (let j = 0; j < 32; j += 1) {
          gradients.wv[0][j] += valueGradient * h2[j];
          hidden2Gradient[j] += this.wv[0][j] * valueGradient;
        }

        const hidden1Gradient = new Float32Array(32);
        for (let i = 0; i < 32; i += 1) {
          const gradient = z2[i] > 0 ? hidden2Gradient[i] : 0;
          gradients.b2[i] += gradient;
          for (let j = 0; j < 32; j += 1) {
            gradients.w2[i][j] += gradient * h1[j];
            hidden1Gradient[j] += this.w2[i][j] * gradient;
          }
        }
        for (let i = 0; i < 32; i += 1) {
          const gradient = z1[i] > 0 ? hidden1Gradient[i] : 0;
          gradients.b1[i] += gradient;
          for (let j = 0; j < OBSERVATIONS; j += 1) {
            gradients.w1[i][j] += gradient * sample.observation[j];
          }
        }
      }

      let normSquared = 0;
      for (const [name, parameter] of parameters) {
        const gradient = gradients[name];
        const rows = Array.isArray(gradient) ? gradient : [gradient];
        for (const row of rows) for (const item of row) normSquared += item * item;
      }
      const normScale = Math.min(1, 0.5 / (Math.sqrt(normSquared) + 1e-8));
      this.updateCount += 1;
      const beta1 = 0.9;
      const beta2 = 0.999;
      const correction1 = 1 - beta1 ** this.updateCount;
      const correction2 = 1 - beta2 ** this.updateCount;
      for (const [name, parameter] of parameters) {
        const gradient = gradients[name];
        if (Array.isArray(parameter)) {
          if (!this.m[name]) {
            this.m[name] = parameter.map((row) => new Float32Array(row.length));
            this.v[name] = parameter.map((row) => new Float32Array(row.length));
          }
          for (let i = 0; i < parameter.length; i += 1) {
            this.applyAdamRow(parameter[i], gradient[i], this.m[name][i], this.v[name][i], learningRate, normScale, correction1, correction2);
          }
        } else {
          if (!this.m[name]) {
            this.m[name] = new Float32Array(parameter.length);
            this.v[name] = new Float32Array(parameter.length);
          }
          this.applyAdamRow(parameter, gradient, this.m[name], this.v[name], learningRate, normScale, correction1, correction2);
        }
      }
      return approximateKl / samples.length;
    }

    applyAdamRow(parameter, gradient, firstMoment, secondMoment, learningRate, normScale, correction1, correction2) {
      for (let i = 0; i < parameter.length; i += 1) {
        const grad = gradient[i] * normScale;
        firstMoment[i] = 0.9 * firstMoment[i] + 0.1 * grad;
        secondMoment[i] = 0.999 * secondMoment[i] + 0.001 * grad * grad;
        const first = firstMoment[i] / correction1;
        const second = secondMoment[i] / correction2;
        parameter[i] -= learningRate * first / (Math.sqrt(second) + 1e-8);
      }
    }

    save() {
      const data = {};
      for (const key of ["w1", "b1", "w2", "b2", "wp", "bp", "wv", "bv"]) {
        const value = this[key];
        data[key] = Array.isArray(value) ? value.map((row) => Array.from(row)) : Array.from(value);
      }
      return data;
    }

    load(data) {
      if (!data || !Array.isArray(data.w1) || data.w1.length !== 32) throw new Error("Saved brain has an incompatible format.");
      for (const key of ["w1", "b1", "w2", "b2", "wp", "bp", "wv", "bv"]) {
        const current = this[key];
        const source = data[key];
        if (Array.isArray(current)) {
          if (!Array.isArray(source) || source.length !== current.length) throw new Error("Saved brain is incomplete.");
          this[key] = source.map((row, i) => {
            if (!Array.isArray(row) || row.length !== current[i].length) throw new Error("Saved brain has incompatible weights.");
            return Float32Array.from(row);
          });
        } else {
          if (!Array.isArray(source) || source.length !== current.length) throw new Error("Saved brain has incompatible biases.");
          this[key] = Float32Array.from(source);
        }
      }
      this.updateCount = 0;
    }
  }

  class PPOTrainer {
    constructor(agent) {
      this.agent = agent;
      this.curriculumStage = 0;
      this.environment = new PlatformEnvironment(this.curriculumStage);
      this.observation = this.environment.observe();
      this.steps = 0;
      this.episodes = 0;
      this.recentOutcomes = [];
      this.bestProgress = 0;
      this.rolloutLength = 192;
      this.minibatchSize = 32;
      this.epochs = 3;
      this.learningRateScale = 1;
      this.lastApproxKl = 0;
      this.learningScheduleSteps = 0;
    }

    trainRollout() {
      const rollout = [];
      for (let i = 0; i < this.rolloutLength; i += 1) {
        const { probabilities, value } = this.agent.forward(this.observation);
        const action = this.agent.choose(this.observation);
        const oldLogProbability = Math.log(Math.max(probabilities[action], 1e-8));
        const result = this.environment.step(action);
        const nextValue = result.done ? 0 : this.agent.forward(result.observation).value;
        rollout.push({
          observation: this.observation,
          action,
          oldLogProbability,
          value,
          nextValue,
          reward: result.reward,
          done: result.done,
          advantage: 0,
          returnValue: 0,
        });
        this.observation = result.observation;
        this.steps += 1;
        this.learningScheduleSteps += 1;
        this.bestProgress = Math.max(this.bestProgress, this.environment.bestProgress);
        if (result.done) {
          this.episodes += 1;
          this.recentOutcomes.push(result.outcome === "finished" ? 1 : 0);
          if (this.recentOutcomes.length > 12) this.recentOutcomes.shift();
          if (!this.advanceCurriculumIfReady()) {
            this.observation = this.environment.reset();
          }
        }
      }

      let advantage = 0;
      for (let i = rollout.length - 1; i >= 0; i -= 1) {
        const sample = rollout[i];
        const continuation = sample.done ? 0 : 1;
        const delta = sample.reward + 0.99 * sample.nextValue * continuation - sample.value;
        advantage = delta + 0.99 * 0.95 * continuation * advantage;
        sample.advantage = advantage;
        sample.returnValue = advantage + sample.value;
      }

      const mean = rollout.reduce((sum, sample) => sum + sample.advantage, 0) / rollout.length;
      const variance = rollout.reduce((sum, sample) => sum + (sample.advantage - mean) ** 2, 0) / rollout.length;
      const standardDeviation = Math.sqrt(variance) + 1e-8;
      for (const sample of rollout) sample.advantage = (sample.advantage - mean) / standardDeviation;

      const learningRate = this.learningRate;
      const targetKl = 0.015;
      let klTotal = 0;
      let maxKl = 0;
      let minibatches = 0;
      let stopEarly = false;
      for (let epoch = 0; epoch < this.epochs; epoch += 1) {
        for (let i = rollout.length - 1; i > 0; i -= 1) {
          const j = randomIndex(i + 1);
          [rollout[i], rollout[j]] = [rollout[j], rollout[i]];
        }
        for (let start = 0; start < rollout.length; start += this.minibatchSize) {
          const kl = this.agent.train(rollout.slice(start, start + this.minibatchSize), learningRate);
          klTotal += kl;
          maxKl = Math.max(maxKl, kl);
          minibatches += 1;
          if (kl > targetKl * 2) {
            stopEarly = true;
            break;
          }
        }
        if (stopEarly) break;
      }
      this.lastApproxKl = minibatches ? klTotal / minibatches : 0;
      if (maxKl > targetKl * 2) this.learningRateScale = Math.max(0.25, this.learningRateScale * 0.5);
      else if (this.lastApproxKl < targetKl * 0.25) this.learningRateScale = Math.min(1.25, this.learningRateScale * 1.05);
    }

    get learningRate() {
      const scheduleProgress = clamp(this.learningScheduleSteps / 5_000_000, 0, 1);
      const scheduledRate = 0.0003 * (1 - 0.9 * scheduleProgress);
      return scheduledRate * this.learningRateScale;
    }

    advanceCurriculumIfReady() {
      if (
        this.curriculumStage >= curriculum.length - 1
        || this.recentOutcomes.length < 12
        || this.successRate < 2 / 3
      ) {
        return false;
      }
      this.curriculumStage += 1;
      this.recentOutcomes = [];
      this.observation = this.environment.setCurriculumStage(this.curriculumStage);
      return true;
    }

    get successRate() {
      if (!this.recentOutcomes.length) return null;
      return this.recentOutcomes.reduce((sum, value) => sum + value, 0) / this.recentOutcomes.length;
    }
  }

  const canvas = document.getElementById("game");
  const context = canvas.getContext("2d");
  const agent = new ActorCritic();
  const trainer = new PPOTrainer(agent);
  const game = new PlatformEnvironment();
  const ui = {
    train: document.getElementById("train-button"),
    watch: document.getElementById("watch-button"),
    reset: document.getElementById("reset-button"),
    steps: document.getElementById("steps-stat"),
    episodes: document.getElementById("episodes-stat"),
    best: document.getElementById("best-stat"),
    success: document.getElementById("success-stat"),
    status: document.getElementById("status"),
    saved: document.getElementById("saved-label"),
    progress: document.getElementById("progress-bar"),
    progressTrack: document.querySelector(".progress-track"),
    mode: document.getElementById("mode-label"),
    progressLabel: document.getElementById("progress-label"),
    activeRunPercent: document.getElementById("active-run-percent"),
    curriculumStage: document.getElementById("curriculum-stage"),
    curriculumSteps: Array.from(document.querySelectorAll(".curriculum-steps span")),
    learningRate: document.getElementById("learning-rate"),
    approxKl: document.getElementById("approx-kl"),
  };
  const heldKeys = new Set();
  let training = false;
  let watching = false;
  let playerObservation = game.observe();
  let playerAction = 0;
  let lastSaveAt = 0;

  function drawBackground(cameraX) {
    const sky = context.createLinearGradient(0, 0, 0, HEIGHT);
    sky.addColorStop(0, "#83c9e5");
    sky.addColorStop(1, "#d5eddf");
    context.fillStyle = sky;
    context.fillRect(0, 0, WIDTH, HEIGHT);

    context.fillStyle = "#ffffff88";
    for (const cloud of [[125, 97, 1], [442, 122, 0.75], [745, 85, 1.15], [1080, 116, 0.85]]) {
      const x = ((cloud[0] - cameraX * 0.18) % (WIDTH + 180) + WIDTH + 180) % (WIDTH + 180) - 70;
      const y = cloud[1];
      const scale = cloud[2];
      context.beginPath();
      context.ellipse(x, y, 35 * scale, 12 * scale, 0, 0, Math.PI * 2);
      context.ellipse(x - 20 * scale, y + 4 * scale, 19 * scale, 10 * scale, 0, 0, Math.PI * 2);
      context.ellipse(x + 21 * scale, y + 4 * scale, 23 * scale, 11 * scale, 0, 0, Math.PI * 2);
      context.fill();
    }

    context.fillStyle = "#9dcab1";
    context.beginPath();
    context.moveTo(0, 404);
    for (let x = -100; x <= WIDTH + 100; x += 180) {
      const hillX = x - ((cameraX * 0.28) % 180);
      context.quadraticCurveTo(hillX + 80, 320, hillX + 180, 404);
    }
    context.lineTo(WIDTH, HEIGHT);
    context.lineTo(0, HEIGHT);
    context.fill();
  }

  function drawWorld(environment, label, progress) {
    const player = environment.player;
    const cameraX = clamp(player.x - 280, 0, WORLD_WIDTH - WIDTH);
    drawBackground(cameraX);

    context.save();
    context.translate(-cameraX, 0);
    for (const platform of environment.platforms) {
      context.fillStyle = "#4d9b70";
      context.fillRect(platform.left, platform.top, platform.right - platform.left, HEIGHT - platform.top + 10);
      context.fillStyle = "#89c978";
      context.fillRect(platform.left, platform.top, platform.right - platform.left, 10);
      context.fillStyle = "#6db969";
      for (let x = platform.left + 12; x < platform.right - 8; x += 29) {
        context.fillRect(x, platform.top + 20, 10, 7);
        context.fillRect(x + 13, platform.top + 37, 7, 6);
      }
    }

    for (const gap of environment.gaps) {
      context.fillStyle = "#293958";
      context.fillRect(gap.left, GROUND_Y, gap.right - gap.left, HEIGHT - GROUND_Y);
      context.fillStyle = "#ed9471";
      for (let x = gap.left + 5; x < gap.right; x += 20) {
        context.beginPath();
        context.moveTo(x, HEIGHT);
        context.lineTo(x + 10, GROUND_Y + 18);
        context.lineTo(x + 20, HEIGHT);
        context.fill();
      }
    }

    for (const [index, sentry] of environment.getSentries().entries()) {
      const rotation = environment.steps * 0.045 + index;
      context.beginPath();
      context.arc(sentry.x, sentry.y, sentry.radius + 9, 0, Math.PI * 2);
      context.fillStyle = "#ff986e20";
      context.fill();
      context.save();
      context.translate(sentry.x, sentry.y);
      context.rotate(rotation);
      context.strokeStyle = "#ffd093";
      context.lineWidth = 3;
      for (let tooth = 0; tooth < 8; tooth += 1) {
        context.rotate(Math.PI / 4);
        context.beginPath();
        context.moveTo(sentry.radius - 1, 0);
        context.lineTo(sentry.radius + 5, 0);
        context.stroke();
      }
      context.restore();
      context.beginPath();
      context.arc(sentry.x, sentry.y, sentry.radius, 0, Math.PI * 2);
      context.fillStyle = "#342d45";
      context.fill();
      context.strokeStyle = "#ffad79";
      context.lineWidth = 2;
      context.stroke();
      context.fillStyle = "#ffe2b7";
      context.beginPath();
      context.arc(sentry.x - 3, sentry.y - 2, 1.5, 0, Math.PI * 2);
      context.arc(sentry.x + 3, sentry.y - 2, 1.5, 0, Math.PI * 2);
      context.fill();
    }

    context.fillStyle = "#fff0a6";
    context.fillRect(WORLD_WIDTH - 53, GROUND_Y - 95, 4, 95);
    context.beginPath();
    context.moveTo(WORLD_WIDTH - 49, GROUND_Y - 95);
    context.lineTo(WORLD_WIDTH - 12, GROUND_Y - 82);
    context.lineTo(WORLD_WIDTH - 49, GROUND_Y - 69);
    context.closePath();
    context.fillStyle = "#ff886e";
    context.fill();

    const x = player.x;
    const y = player.y;
    context.fillStyle = "#293958";
    context.fillRect(x + 3, y + 7, PLAYER_WIDTH - 6, PLAYER_HEIGHT - 6);
    context.fillStyle = "#f4b783";
    context.fillRect(x + 6, y + 2, PLAYER_WIDTH - 12, 13);
    context.fillStyle = "#26344e";
    context.fillRect(x + 4, y, PLAYER_WIDTH - 8, 7);
    context.fillRect(x + 3, y + 13, 5, 5);
    context.fillRect(x + 15, y + 7, 3, 3);
    context.fillStyle = "#f2cb72";
    context.fillRect(x + 2, y + 28, 8, 6);
    context.fillRect(x + 15, y + 28, 8, 6);
    context.restore();

    ui.mode.textContent = label;
    ui.progressLabel.textContent = `${Math.round(progress * 100)}% · ${environment.falls} failures`;
    ui.progress.style.width = `${Math.round(progress * 100)}%`;
    const percent = Math.round(progress * 100);
    ui.progressTrack.setAttribute("aria-valuenow", String(percent));
    ui.activeRunPercent.textContent = `${percent}%`;
  }

  function actionFromKeys() {
    const left = heldKeys.has("ArrowLeft") || heldKeys.has("a");
    const right = heldKeys.has("ArrowRight") || heldKeys.has("d");
    const jump = heldKeys.has(" ") || heldKeys.has("ArrowUp") || heldKeys.has("w");
    if (right && jump) return 3;
    if (left && jump) return 4;
    if (jump) return 5;
    if (left) return 1;
    if (right) return 2;
    return 0;
  }

  function render() {
    if (training) {
      trainer.trainRollout();
      updateTrainingStats();
      if (trainer.steps - lastSaveAt >= 192 * 16) {
        saveBrain();
        lastSaveAt = trainer.steps;
      }
    }
    if (watching) {
      const action = agent.choose(playerObservation, false);
      const result = game.step(action);
      playerObservation = result.observation;
      if (result.done) {
        const finished = result.outcome === "finished";
        const hit = result.outcome === "hit";
        game.reset();
        playerObservation = game.observe();
        ui.status.textContent = finished
          ? "The agent reached the beacon!"
          : hit ? "A sentry tagged the agent. It is trying again." : "The agent fell and is trying again.";
      }
      drawWorld(game, "AGENT PLAY", game.player.x / WORLD_WIDTH);
    } else if (!training) {
      playerAction = actionFromKeys();
      const result = game.step(playerAction);
      playerObservation = result.observation;
      if (result.done) {
        const finished = result.outcome === "finished";
        const hit = result.outcome === "hit";
        game.reset();
        playerObservation = game.observe();
        ui.status.textContent = finished
          ? "Beacon reached. Nice run!"
          : hit ? "A sentry caught you—try another run." : "You fell—try another run.";
      }
      drawWorld(game, "HUMAN PLAY", game.player.x / WORLD_WIDTH);
    } else {
      drawWorld(trainer.environment, "TRAINING SIMULATION", trainer.environment.player.x / trainer.environment.goalX);
    }
    requestAnimationFrame(render);
  }

  function updateTrainingStats() {
    const stage = curriculum[trainer.curriculumStage];
    ui.steps.textContent = trainer.steps.toLocaleString();
    ui.episodes.textContent = trainer.episodes.toLocaleString();
    ui.best.textContent = `${Math.round(trainer.bestProgress * 100)}%`;
    ui.success.textContent = trainer.successRate === null ? "—" : `${Math.round(trainer.successRate * 100)}%`;
    ui.curriculumStage.textContent = `STAGE ${trainer.curriculumStage + 1} / ${curriculum.length} · ${stage.name.toUpperCase()}`;
    ui.curriculumSteps.forEach((element, index) => {
      element.classList.toggle("complete", index < trainer.curriculumStage);
      element.classList.toggle("current", index === trainer.curriculumStage);
    });
    ui.learningRate.textContent = trainer.learningRate.toExponential(1);
    ui.approxKl.textContent = trainer.lastApproxKl.toFixed(3);
    if (training) {
      ui.status.textContent = `Stage ${trainer.curriculumStage + 1}: ${stage.name}. LR ${trainer.learningRate.toExponential(1)} · KL ${trainer.lastApproxKl.toFixed(3)}.`;
    }
  }

  function saveBrain() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        brain: agent.save(),
        steps: trainer.steps,
        episodes: trainer.episodes,
        bestProgress: trainer.bestProgress,
        recentOutcomes: trainer.recentOutcomes,
        curriculumStage: trainer.curriculumStage,
        curriculumVersion: CURRICULUM_VERSION,
        learningRateScale: trainer.learningRateScale,
        lastApproxKl: trainer.lastApproxKl,
        learningScheduleSteps: trainer.learningScheduleSteps,
      }));
      ui.saved.textContent = "CHECKPOINT SAVED";
    } catch (error) {
      ui.saved.textContent = "SAVE FAILED";
      ui.status.textContent = `Could not save the brain: ${error.message}`;
    }
  }

  function loadBrain() {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return;
    const data = JSON.parse(saved);
    agent.load(data.brain);
    const curriculumIsCurrent = data.curriculumVersion === CURRICULUM_VERSION;
    const savedStage = Number.isInteger(data.curriculumStage) ? data.curriculumStage : 0;
    trainer.curriculumStage = clamp(
      curriculumIsCurrent ? savedStage : Math.min(savedStage, 3),
      0,
      curriculum.length - 1,
    );
    trainer.observation = trainer.environment.setCurriculumStage(trainer.curriculumStage);
    trainer.steps = Number.isFinite(data.steps) ? data.steps : 0;
    trainer.episodes = Number.isFinite(data.episodes) ? data.episodes : 0;
    trainer.bestProgress = Number.isFinite(data.bestProgress) ? data.bestProgress : 0;
    trainer.recentOutcomes = curriculumIsCurrent && Array.isArray(data.recentOutcomes)
      ? data.recentOutcomes.slice(-12)
      : [];
    trainer.learningRateScale = curriculumIsCurrent && Number.isFinite(data.learningRateScale)
      ? clamp(data.learningRateScale, 0.25, 1.25)
      : 1;
    trainer.lastApproxKl = curriculumIsCurrent && Number.isFinite(data.lastApproxKl) ? data.lastApproxKl : 0;
    trainer.learningScheduleSteps = curriculumIsCurrent && Number.isFinite(data.learningScheduleSteps)
      ? Math.max(0, data.learningScheduleSteps)
      : 0;
    lastSaveAt = trainer.steps;
    document.querySelector(".intro").textContent = "Loaded a checkpoint from this browser. Continue training it or watch its current policy.";
    ui.saved.textContent = "CHECKPOINT SAVED";
    ui.status.textContent = curriculumIsCurrent
      ? `Loaded saved brain after ${trainer.steps.toLocaleString()} training steps.`
      : `Updated saved brain. Resuming at stage ${trainer.curriculumStage + 1} with a fresh learning-rate schedule.`;
    updateTrainingStats();
  }

  ui.train.addEventListener("click", () => {
    training = !training;
    watching = false;
    ui.train.textContent = training ? "Ⅱ  Pause training" : "▶  Resume training";
    ui.watch.textContent = "◎  Watch the agent";
    if (!training) {
      ui.status.textContent = `Paused at ${trainer.steps.toLocaleString()} steps · LR ${trainer.learningRate.toExponential(1)} · KL ${trainer.lastApproxKl.toFixed(3)}.`;
      saveBrain();
    } else {
      const stage = curriculum[trainer.curriculumStage];
      ui.status.textContent = trainer.steps
        ? `Continuing at stage ${trainer.curriculumStage + 1}: ${stage.name}. You can pause at any time.`
        : `Starting at stage 1: ${stage.name}. Training will advance as performance improves.`;
    }
  });

  ui.watch.addEventListener("click", () => {
    watching = !watching;
    training = false;
    ui.train.textContent = trainer.steps ? "▶  Resume training" : "▶  Start training";
    ui.watch.textContent = watching ? "■  Stop watching" : "◎  Watch the agent";
    ui.status.textContent = watching
      ? "The agent is choosing actions with its current policy."
      : "Agent play stopped.";
    if (watching && trainer.steps) saveBrain();
    game.reset();
    playerObservation = game.observe();
  });

  ui.reset.addEventListener("click", () => {
    if (training) {
      training = false;
    }
    watching = false;
    ui.train.textContent = "▶  Start training";
    ui.watch.textContent = "◎  Watch the agent";
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (error) {
      ui.status.textContent = `Could not remove the saved brain: ${error.message}`;
      return;
    }
    const freshAgent = new ActorCritic();
    for (const key of ["w1", "b1", "w2", "b2", "wp", "bp", "wv", "bv", "m", "v", "updateCount"]) {
      agent[key] = freshAgent[key];
    }
    trainer.steps = 0;
    trainer.episodes = 0;
    trainer.recentOutcomes = [];
    trainer.bestProgress = 0;
    trainer.curriculumStage = 0;
    trainer.learningRateScale = 1;
    trainer.lastApproxKl = 0;
    trainer.learningScheduleSteps = 0;
    trainer.observation = trainer.environment.setCurriculumStage(0);
    lastSaveAt = 0;
    updateTrainingStats();
    ui.saved.textContent = "NO CHECKPOINT";
    document.querySelector(".intro").textContent = "Starts with random weights. Train it through long jumps, rising platforms, and moving sentries.";
    ui.status.textContent = "Brain reset to random weights.";
  });

  window.addEventListener("keydown", (event) => {
    if (["ArrowLeft", "ArrowRight", "ArrowUp", " "].includes(event.key)) event.preventDefault();
    heldKeys.add(event.key);
  });
  window.addEventListener("keyup", (event) => heldKeys.delete(event.key));
  window.addEventListener("blur", () => heldKeys.clear());
  window.addEventListener("beforeunload", () => {
    if (trainer.steps > 0) saveBrain();
  });

  try {
    loadBrain();
  } catch (error) {
    ui.status.textContent = `Could not load the saved brain: ${error.message}`;
    ui.saved.textContent = "CHECKPOINT ERROR";
  }
  updateTrainingStats();
  drawWorld(game, "HUMAN PLAY", 0);
  requestAnimationFrame(render);
})();
