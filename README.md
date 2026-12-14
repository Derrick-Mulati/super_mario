# Trailblazer Platform Lab

A self-contained browser platformer and reinforcement-learning demo. Its small PPO actor–critic starts with random weights and learns in a custom, original course. It does not connect to or control the commercial Super Mario games.

## Run it

From this directory, start a local static server:

```sh
python3 -m http.server 8000
```

Open [http://localhost:8000](http://localhost:8000). Use the arrow keys (or A/D) to move and Space, Up, or W to jump. Select **Start training** to train the agent; pause it whenever you like, or select **Watch the agent** to evaluate its current policy on the full course. Training follows a nine-stage curriculum: it begins with a safe run-up, adds jumps with a practice-sized third gap before widening it, then adds moving sentries one at a time. A stage advances after at least 8 of the last 12 attempts succeed. The full Ridgeline course includes six wide gaps, rising platforms, and seven moving sentries. Training can run for a long time, and mastering the course is not guaranteed.

The learned neural-network weights, curriculum stage, learning-rate scale, and training statistics are saved in the current browser's local storage. **Reset learned brain** deletes the current checkpoint and starts from random weights. Older checkpoints with a different observation shape are not loaded; compatible weights are preserved when the curriculum is revised.

## Learning approach

- Categorical policy and value heads with two 32-unit ReLU hidden layers
- Proximal Policy Optimization with a clipped policy objective, entropy bonus, and Adam
- A base 3e-4 learning rate annealed toward 3e-5 over five million frames; KL feedback adjusts a bounded 0.25–1.25 rate scale and stops epochs when policy updates are too large
- Generalized advantage estimation, advantage normalization, and gradient clipping
- A compact vector observation of player motion, the next platform, curriculum stage, and nearest moving sentry; dense forward-progress rewards, a small safe-landing reward, penalties for falling or getting hit, and a bonus for finishing each stage

All game simulation and learning run locally in the browser. This is a deliberately small educational baseline, not a claim of state-of-the-art performance or a pre-trained expert.
