<!-- AI assisted with Claude -->
# Code Review Bot

Homework site for CSCI E-96, Session 7 (decision trees and random forests). An AI reviewer checks AI written R scripts against a checklist (leakage, split, reproducibility, model type, metric and baseline, conclusions). Students mark each finding Agree or Disagree with a reason, list the real problems the reviewer missed, and submit one signed JSON per graded scenario.

Learning goals:
1. AI code reviewers raise false alarms and miss real problems.
2. The problems that matter in machine learning code (leakage, test set misuse, baselines) need human judgment and knowledge of the data.

Scenarios: a decision tree (rpart) and a random forest (randomForest) on public/data/loans_model.csv, each shown with a data dictionary, the script and its output, plus an optional "my own code" box. Settings are in `public/config.js`. The API, access codes and budgets come from [SPA-foundation](https://github.com/kwartler/SPA-foundation).

Deploy: `npx wrangler deploy`
