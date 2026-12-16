# Submitting to Agora Recipes

Catalog: https://github.com/AgoraIO-Community/agora-recipes (PRs go to the `staging` branch; no Issue first).

1. Push this repo public (`anishTPM/ai-interview-room`, `main`) and note the commit SHA that contains `docs/recipe-cover.webp`.
2. In `recipe.json` here, replace both `COMMIT_SHA` with that SHA.
3. Fork agora-recipes, then:
   ```powershell
   git clone https://github.com/anishTPM/agora-recipes; cd agora-recipes
   git remote add upstream https://github.com/AgoraIO-Community/agora-recipes
   git fetch upstream; git switch -c add-ai-interview-room upstream/staging
   mkdir content/recipes/ai-interview-room
   copy <this folder>\recipe.json content/recipes/ai-interview-room/recipe.json
   pnpm install; npm run build      # fetches the README guide; commit anything it generates under content/generated/recipes/
   git add -A; git commit -m "Add AI Interview Room"; git push -u origin add-ai-interview-room
   ```
4. Open a PR from your branch to **AgoraIO-Community/agora-recipes `staging`**, title "Add AI Interview Room", body from `PR.md`.
5. Optional: ask the maintainers in the PR to add your author avatar (`content/authors.json`, key `Anish Shah`, profile https://github.com/anishTPM).
