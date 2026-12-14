# Trailblazer Platform Lab

A self-contained browser platformer and reinforcement-learning demo. Its small PPO actor–critic starts with random weights and learns in a custom, original course. It does not connect to or control the commercial Super Mario games.

## Run it

From this directory, start a local static server:

```sh
python3 -m http.server 8000
```

Open [http://localhost:8000](http://localhost:8000). Use the arrow keys (or A/D) to move and Space, Up, or W to jump. Select **Start training** to train the agent; pause it whenever you like, or select **Watch the agent** to evaluate its current policy. The longer Ridgeline course includes six wide gaps, rising platforms, and seven moving sentries. Training can run for a long time, and mastering the course is not guaranteed.

The learned neural-network weights and training statistics are saved in the current browser's local storage. **Reset learned brain** deletes the current checkpoint and starts from random weights. The upgraded course uses a new observation shape; it starts a fresh model rather than loading older checkpoints.

## Learning approach

- Categorical policy and value heads with two 32-unit ReLU hidden layers
- Proximal Policy Optimization with a clipped policy objective, entropy bonus, and Adam
- Generalized advantage estimation, advantage normalization, and gradient clipping
- A compact vector observation of player motion, the next platform, and the nearest moving sentry; reward for forward progress, with penalties for falling or getting hit and a bonus for finishing

All game simulation and learning run locally in the browser. This is a deliberately small educational baseline, not a claim of state-of-the-art performance or a pre-trained expert.
