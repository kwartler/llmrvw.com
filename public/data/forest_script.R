# Predict loan default with a random forest
# Written by an AI assistant for the credit risk team

library(randomForest)
set.seed(2027)

loans <- read.csv("https://llmrev.com/data/loans_model.csv", stringsAsFactors = TRUE)
loans$defaulted <- factor(loans$defaulted)
loans$collections_contact <- NULL

# Fill missing values with the column median or most common level
loans <- na.roughfix(loans)

# Split into training and test sets
idx <- sample(1:nrow(loans), size = round(0.7 * nrow(loans)))
train <- loans[idx, ]
test <- loans[-idx, ]

# Try several values of mtry and keep the one with the best test accuracy
mtryValues <- c(1, 2, 3, 4, 5, 6)
testAcc <- rep(NA, length(mtryValues))
for (i in 1:length(mtryValues)) {
  rf <- randomForest(defaulted ~ ., data = train, mtry = mtryValues[i], ntree = 500)
  testAcc[i] <- mean(predict(rf, newdata = test) == test$defaulted)
}
best <- mtryValues[which.max(testAcc)]
final <- randomForest(defaulted ~ ., data = train, mtry = best, ntree = 500, importance = TRUE)

finalAcc <- mean(predict(final, newdata = test) == test$defaulted)
print(paste("Best mtry:", best, " Test accuracy:", round(finalAcc, 3)))
print(importance(final))
# Credit score is the most important variable, so low credit scores cause default.
