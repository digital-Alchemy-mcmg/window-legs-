# Baseline recovery

The authoritative baseline commit is `de7740c2ea6699207e8c9bb52514a725a04b5939`.

Verify the Git object and protected local reference:

```sh
git cat-file -e de7740c2ea6699207e8c9bb52514a725a04b5939^{commit}
git rev-parse baseline/ai-studio-de7740c^{}
```

The local recovery package is `/workspace/baselines/window-legs-de7740c2ea6699207e8c9bb52514a725a04b5939.tar.gz`, SHA-256 `341c551ed3d08ceffab8ca796863796d6a6fb68d83036164310d315c96a940a8`. This environment-local path is not portable; before migration, copy the verified archive into operator-authorized durable storage and record that placement without credentials.

Restore into an empty destination with `tar -xzf <verified-archive> -C <destination>`. Never extract over a working checkout. The archive contains the tracked baseline distribution, not Git history.

