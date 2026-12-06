# Baseline recovery

The authoritative baseline commit is `de7740c2ea6699207e8c9bb52514a725a04b5939`.

Verify the Git object and protected local reference:

```sh
git cat-file -e de7740c2ea6699207e8c9bb52514a725a04b5939^{commit}
git rev-parse baseline/ai-studio-de7740c^{}
```

The recovery package is stored at `provenance/baseline/archive/window-legs-de7740c2-baseline.tar.gz` in the private repository and pinned by `archive/mara-baseline-de7740c`. Its SHA-256 is `341c551ed3d08ceffab8ca796863796d6a6fb68d83036164310d315c96a940a8`. A local verified copy also exists at `/workspace/baselines/window-legs-de7740c2ea6699207e8c9bb52514a725a04b5939.tar.gz` in the current cloud environment.

Restore into an empty destination with `tar -xzf <verified-archive> -C <destination>`. Never extract over a working checkout. The archive contains the tracked baseline distribution, not Git history.

