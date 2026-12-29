
require("dotenv").config();

const express = require("express");
const multer = require("multer");
const path = require("path");
const { randomUUID } = require("crypto");

const {
    S3Client,
    PutObjectCommand,
    DeleteObjectCommand,
    GetObjectCommand
} = require("@aws-sdk/client-s3");

const {
    DynamoDBClient
} = require("@aws-sdk/client-dynamodb");

const {
    DynamoDBDocumentClient,
    PutCommand,
    GetCommand,
    ScanCommand,
    DeleteCommand
} = require("@aws-sdk/lib-dynamodb");

const { getSignedUrl } =
    require("@aws-sdk/s3-request-presigner");

const app = express();

// =====================================
// 1. CONFIGURATION
// =====================================

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "127.0.0.1";

const REGION = process.env.AWS_REGION || "ap-south-1";
const BUCKET_NAME = process.env.BUCKET_NAME;
const TABLE_NAME = process.env.TABLE_NAME;

if (!BUCKET_NAME || !TABLE_NAME) {
    throw new Error(
        "Missing BUCKET_NAME or TABLE_NAME in environment configuration."
    );
}

// =====================================
// 2. AWS CONNECTION
// =====================================

// Uses EC2 IAM Role automatically.
// Do not hardcode AWS access keys.

const s3 = new S3Client({
    region: REGION
});

const dynamoClient = new DynamoDBClient({
    region: REGION
});

const db = DynamoDBDocumentClient.from(dynamoClient, {
    marshallOptions: {
        removeUndefinedValues: true
    }
});

// =====================================
// 3. MIDDLEWARE
// =====================================

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));

app.use(express.static(
    path.join(__dirname, "public")
));

// =====================================
// 4. IMAGE UPLOAD CONFIGURATION
// =====================================

const upload = multer({

    storage: multer.memoryStorage(),

    limits: {
        fileSize: 5 * 1024 * 1024,
        files: 1
    },

    fileFilter: (req, file, cb) => {

        const allowedTypes = [
            "image/jpeg",
            "image/png",
            "image/webp"
        ];

        if (!allowedTypes.includes(file.mimetype)) {
            return cb(
                new Error("Only JPG, PNG and WebP images are allowed.")
            );
        }

        cb(null, true);
    }
});

// =====================================
// 5. VALIDATION
// =====================================

function validateUserId(userId) {

    return (
        typeof userId === "string" &&
        /^[a-zA-Z0-9_-]{1,50}$/.test(userId.trim())
    );
}

function validateName(name) {

    return (
        typeof name === "string" &&
        name.trim().length >= 2 &&
        name.trim().length <= 100
    );
}

function validateEmail(email) {

    return (
        typeof email === "string" &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
    );
}

// =====================================
// 6. UPLOAD IMAGE TO S3
// =====================================

async function uploadImage(file) {

    if (!file) return null;

    const extensions = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp"
    };

    const imageKey =
        `users/${randomUUID()}${extensions[file.mimetype]}`;

    await s3.send(
        new PutObjectCommand({
            Bucket: BUCKET_NAME,
            Key: imageKey,
            Body: file.buffer,
            ContentType: file.mimetype
        })
    );

    return imageKey;
}

// =====================================
// 7. DELETE IMAGE FROM S3
// =====================================

async function deleteImage(imageKey) {

    if (!imageKey) return;

    await s3.send(
        new DeleteObjectCommand({
            Bucket: BUCKET_NAME,
            Key: imageKey
        })
    );
}

// =====================================
// 8. GENERATE IMAGE URL
// =====================================

async function createImageURL(imageKey) {

    if (!imageKey) return "";

    return getSignedUrl(
        s3,

        new GetObjectCommand({
            Bucket: BUCKET_NAME,
            Key: imageKey
        }),

        {
            expiresIn: 3600
        }
    );
}

// =====================================
// 9. ADD USER
// =====================================

app.post(
    "/api/users",
    upload.single("image"),
    async (req, res) => {

        let imageKey = null;

        try {

            const { userId, name, email } = req.body;

            if (!validateUserId(userId)) {
                return res.status(400).json({
                    message: "Invalid User ID."
                });
            }

            if (!validateName(name)) {
                return res.status(400).json({
                    message: "Name must contain 2 to 100 characters."
                });
            }

            if (!validateEmail(email)) {
                return res.status(400).json({
                    message: "Please enter a valid email."
                });
            }

            const userIdValue = userId.trim();

            const existing = await db.send(
                new GetCommand({
                    TableName: TABLE_NAME,
                    Key: {
                        UserID: userIdValue
                    }
                })
            );

            if (existing.Item) {
                return res.status(409).json({
                    message: "This User ID already exists."
                });
            }

            imageKey = await uploadImage(req.file);

            const user = {
                UserID: userIdValue,
                Name: name.trim(),
                Email: email.trim(),
                ImageKey: imageKey || ""
            };

            await db.send(
                new PutCommand({
                    TableName: TABLE_NAME,
                    Item: user,
                    ConditionExpression:
                        "attribute_not_exists(UserID)"
                })
            );

            return res.status(201).json({
                message: "User added successfully.",
                user: {
                    ...user,
                    ImageURL: await createImageURL(imageKey)
                }
            });

        } catch (error) {

            if (imageKey) {
                await deleteImage(imageKey).catch(err => {
                    console.error("Image cleanup failed:", err.message);
                });
            }

            if (error.name === "ConditionalCheckFailedException") {
                return res.status(409).json({
                    message: "This User ID already exists."
                });
            }

            console.error("Add User Error:", error);

            return res.status(500).json({
                message: "Unable to add user."
            });
        }
    }
);

// =====================================
// 10. GET ALL USERS
// =====================================

app.get("/api/users", async (req, res) => {

    try {

        let users = [];
        let lastKey;

        do {

            const result = await db.send(
                new ScanCommand({
                    TableName: TABLE_NAME,
                    ExclusiveStartKey: lastKey
                })
            );

            users.push(...(result.Items || []));

            lastKey = result.LastEvaluatedKey;

        } while (lastKey);

        const formattedUsers = await Promise.all(

            users.map(async user => ({

                ...user,

                ImageURL: await createImageURL(user.ImageKey)

            }))
        );

        return res.json(formattedUsers);

    } catch (error) {

        console.error("Get Users Error:", error);

        return res.status(500).json({
            message: "Unable to fetch users."
        });
    }
});

// =====================================
// 11. GET SINGLE USER
// =====================================

app.get("/api/users/:id", async (req, res) => {

    try {

        const userId = req.params.id;

        const result = await db.send(
            new GetCommand({
                TableName: TABLE_NAME,
                Key: {
                    UserID: userId
                }
            })
        );

        if (!result.Item) {
            return res.status(404).json({
                message: "User not found."
            });
        }

        const user = {
            ...result.Item,
            ImageURL: await createImageURL(result.Item.ImageKey)
        };

        return res.json(user);

    } catch (error) {

        console.error("Get Single User Error:", error);

        return res.status(500).json({
            message: "Unable to fetch user."
        });
    }
});

// =====================================
// 12. UPDATE USER
// =====================================

app.put(
    "/api/users/:id",
    upload.single("image"),
    async (req, res) => {

        let newImageKey = null;

        try {

            const userId = req.params.id;
            const { name, email } = req.body;

            if (!validateUserId(userId)) {
                return res.status(400).json({
                    message: "Invalid User ID."
                });
            }

            if (!validateName(name)) {
                return res.status(400).json({
                    message: "Invalid name."
                });
            }

            if (!validateEmail(email)) {
                return res.status(400).json({
                    message: "Invalid email."
                });
            }

            const existing = await db.send(
                new GetCommand({
                    TableName: TABLE_NAME,
                    Key: {
                        UserID: userId
                    }
                })
            );

            if (!existing.Item) {
                return res.status(404).json({
                    message: "User not found."
                });
            }

            const oldImageKey = existing.Item.ImageKey || "";

            if (req.file) {
                newImageKey = await uploadImage(req.file);
            }

            const updatedUser = {
                UserID: userId,
                Name: name.trim(),
                Email: email.trim(),
                ImageKey: newImageKey || oldImageKey
            };

            await db.send(
                new PutCommand({
                    TableName: TABLE_NAME,
                    Item: updatedUser,
                    ConditionExpression:
                        "attribute_exists(UserID)"
                })
            );

            // Remove previous image only after successful update.

            if (newImageKey && oldImageKey) {

                await deleteImage(oldImageKey).catch(error => {
                    console.error("Old image cleanup failed:", error.message);
                });
            }

            return res.json({
                message: "User updated successfully.",
                user: {
                    ...updatedUser,
                    ImageURL: await createImageURL(
                        updatedUser.ImageKey
                    )
                }
            });

        } catch (error) {

            if (newImageKey) {
                await deleteImage(newImageKey).catch(err => {
                    console.error("Image cleanup failed:", err.message);
                });
            }

            console.error("Update User Error:", error);

            return res.status(500).json({
                message: "Unable to update user."
            });
        }
    }
);

// =====================================
// 13. DELETE USER
// =====================================

app.delete("/api/users/:id", async (req, res) => {

    try {

        const userId = req.params.id;

        const result = await db.send(
            new GetCommand({
                TableName: TABLE_NAME,
                Key: {
                    UserID: userId
                }
            })
        );

        if (!result.Item) {
            return res.status(404).json({
                message: "User not found."
            });
        }

        await db.send(
            new DeleteCommand({
                TableName: TABLE_NAME,
                Key: {
                    UserID: userId
                },
                ConditionExpression: "attribute_exists(UserID)"
            })
        );

        let imageCleanupWarning = false;

        if (result.Item.ImageKey) {

            try {
                await deleteImage(result.Item.ImageKey);
            } catch (error) {
                imageCleanupWarning = true;
                console.error("S3 cleanup failed:", error.message);
            }
        }

        return res.json({
            message: imageCleanupWarning
                ? "User deleted, but image cleanup failed."
                : "User deleted successfully."
        });

    } catch (error) {

        console.error("Delete User Error:", error);

        return res.status(500).json({
            message: "Unable to delete user."
        });
    }
});

// =====================================
// 14. HEALTH CHECK
// =====================================

app.get("/health", (req, res) => {

    res.status(200).json({
        status: "OK",
        message: "AwsStudentapp server is running.",
        region: REGION
    });
});

// =====================================
// 15. ERROR HANDLING
// =====================================

app.use((err, req, res, next) => {

    console.error("Application Error:", err);

    if (res.headersSent) {
        return next(err);
    }

    let status = 500;

    if (err instanceof multer.MulterError) {
        status = err.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    } else if (err.message?.includes("Only JPG")) {
        status = 400;
    } else if (err.type === "entity.too.large") {
        status = 413;
    }

    res.status(status).json({
        message: status === 500
            ? "Internal server error."
            : err.message
    });
});

// =====================================
// 16. START SERVER
// =====================================

app.listen(PORT, HOST, () => {

    console.log("--------------------------------");
    console.log("AWS STUDENT MANAGEMENT SYSTEM");
    console.log("--------------------------------");

    console.log(`Server: http://${HOST}:${PORT}`);
    console.log("AWS Region:", REGION);
    console.log("S3 Bucket:", BUCKET_NAME);
    console.log("DynamoDB Table:", TABLE_NAME);
    console.log("Authentication: IAM Role / AWS SDK");
    console.log("--------------------------------");

});
