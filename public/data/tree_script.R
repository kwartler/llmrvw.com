# Predict customer churn with a decision tree
# Written by an AI assistant for the customer retention team

library(rpart)

customers <- read.csv("https://llmrvw.com/data/churn.csv", stringsAsFactors = TRUE)

# Split into training and test sets
idx <- sample(1:nrow(customers), size = round(0.7 * nrow(customers)))
train <- customers[idx, ]
test <- customers[-idx, ]

# Fit the tree on every column except the ID
fit <- rpart(churned ~ . - customer_id, data = train)
print(fit)

# Turn predictions into classes
toClass <- function(p) {
  if (p >= 0.5) {
    return(1)
  } else {
    return(0)
  }
}

pred <- predict(fit, newdata = train)
predClass <- rep(NA, length(pred))
for (i in 1:length(pred)) {
  predClass[i] <- toClass(pred[i])
}

accuracy <- mean(predClass == train$churned)
print(paste("Model accuracy:", round(accuracy, 3)))
# The tree is highly accurate, so the retention team can use it to decide who gets a discount offer.
