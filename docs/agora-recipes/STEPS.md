# Submitting to Agora Recipes

Catalog: https://github.com/AgoraIO-Community/agora-recipes (pull requests go to the `staging` branch; no Issue first).

Submitted on 2026-12-20 from the branch `add-ai-interview-room` of https://github.com/anishTPM/agora-recipes.
To update the entry later, repeat the steps below on a new branch and open another pull request.

## One-time setup

1. Fork https://github.com/AgoraIO-Community/agora-recipes on GitHub (keep the name `agora-recipes`).
2. Install pnpm: `npm install -g pnpm`.

## Steps (PowerShell, from the folder that holds this project, e.g. `D:\IMP\CodeAll\agora-demo`)

```powershell
git clone https://github.com/anishTPM/agora-recipes
cd agora-recipes
git remote add upstream https://github.com/AgoraIO-Community/agora-recipes
git fetch upstream
git switch -c add-ai-interview-room upstream/staging
New-Item -ItemType Directory -Force content/recipes/ai-interview-room
Copy-Item ..\agora-code\docs\agora-recipes\recipe.json content/recipes/ai-interview-room/recipe.json
pnpm install
npm run build
```

The build fetches the README guide and writes `content/generated/recipes/ai-interview-room.json`. It also refreshes every other entry's generated file and `next-env.d.ts`: keep only this entry's files, as Agora asks for focused pull requests.

```powershell
git restore content/generated/recipes next-env.d.ts
git status --short   # remove any other new files under content/generated/recipes/ that are not ai-interview-room
git add content/recipes/ai-interview-room content/generated/recipes/ai-interview-room.json
git commit -m "Add AI Interview Room"
git push -u origin add-ai-interview-room
```

`git restore` leaves untracked files alone, so the new `ai-interview-room.json` stays.

## Open the pull request

https://github.com/AgoraIO-Community/agora-recipes/compare/staging...anishTPM:agora-recipes:add-ai-interview-room?expand=1

- Base: AgoraIO-Community/agora-recipes, branch `staging`.
- Title: "Add AI Interview Room". Description: copy `PR.md`.
- Optional: ask the maintainers in the pull request to add your author avatar (`content/authors.json`, key `Anish Shah`, profile https://github.com/anishTPM).

## Thumbnail

`recipe.json` points the thumbnail at `docs/recipe-cover.webp` pinned to commit 2629d46, so it never changes underneath the catalog. To use a new screenshot, commit it, then update both `thumbnail` and `thumbnailSource` to the new commit.
