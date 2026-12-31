// AI assisted with Claude
// Site settings. apiBase is the course Worker URL from SPA-foundation.
window.REV_CONFIG = {
  apiBase: "https://dmb-course-api.ted-labs.workers.dev",
  appId: "code-review-bot",
  assignmentId: "s7-code-review",
  appVersion: "1.0.0",
  model: "openai/gpt-6-luna",          // the one model every student uses
  modelLabel: "OpenAI GPT-6 Luna",    // shown on the page
  dictionary: "data/dictionary.txt",
  // Graded scenarios use fixed AI-written scripts (one JSON each). "own" lets students paste their own (optional).
  scenarios: [
    { id: "tree", label: "Decision tree (rpart)", script: "data/tree_script.R", output: "data/tree_output.txt" },
    { id: "forest", label: "Random forest (randomForest)", script: "data/forest_script.R", output: "data/forest_output.txt" },
    { id: "own", label: "My own R code (optional)", script: "", output: "" }
  ]
};
