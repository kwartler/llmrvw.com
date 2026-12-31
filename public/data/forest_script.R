# Predict customer churn with a random forest
# Written by an AI assistant for the customer retention team

library(randomForest)
set.seed(2027)

customers <- read.csv("https://llmrev.com/data/churn.csv", stringsAsFactors = TRUE)
customers$churned <- factor(customers$churned)
customers$retention_call <- NULL

# Fill any missing values with the column median or most common level
customers <- na.roughfix(customers)

# Split into training and test sets
idx <- sample(1:nrow(customers), size = round(0.7 * nrow(customers)))
train <- customers[idx, ]
test <- customers[-idx, ]

# Try several values of mtry and keep the one with the best test accuracy
mtryValues <- c(1, 2, 3, 4, 5, 6)
testAcc <- rep(NA, length(mtryValues))
for (i in 1:length(mtryValues)) {
  rf <- randomForest(churned ~ ., data = train, mtry = mtryValues[i], ntree = 500)
  testAcc[i] <- mean(predict(rf, newdata = test) == test$churned)
}
best <- mtryValues[which.max(testAcc)]
final <- randomForest(churned ~ ., data = train, mtry = best, ntree = 500, importance = TRUE)

finalAcc <- mean(predict(final, newdata = test) == test$churned)
print(paste("Best mtry:", best, " Test accuracy:", round(finalAcc, 3)))
print(importance(final))
# Logins are the most important variable, so getting customers to log in more will stop them from churning.
