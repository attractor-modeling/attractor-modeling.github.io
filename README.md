# Attractor Modeling (AM)

Project page for **Generative Energy-Based Models via Attractor Modeling**, by William Gao and Yilun Du.

- Project page: https://attractor-modeling.github.io
- Paper (arXiv): https://arxiv.org/abs/2612.50291
- Code: https://github.com/wgao9719/attractor-modeling

Attractor Modeling (AM) trains a generative energy-based model (EBM) through distribution matching. At each
iteration, AM samples from the model with Langevin dynamics and reshapes the energy along those sampling
trajectories so that the samples match the data, at several sampling horizons. The result is a single
time-independent energy that generates images from noise, reaching 1.59 FID on ImageNet 256×256, and that
also supports compositional generation and sample scoring.

## Citation

```bibtex
@misc{gao2026attractor,
  title         = {Generative Energy-Based Models via Attractor Modeling},
  author        = {Gao, William and Du, Yilun},
  year          = {2026},
  eprint        = {2612.50291},
  archivePrefix = {arXiv},
  primaryClass  = {cs.LG}
}
```
