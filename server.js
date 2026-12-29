
const express = require("express");
const multer = require("multer");
const dotenv = require("dotenv");
const path = require("path");
const { randomUUID } = require("crypto");

dotenv.config();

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

const {
  getSignedUrl
} = require("@aws-sdk/s3-request-presigner");

const app = express();

// =====================================
// 1. APPLICATION CONFIGURATION
// =====================================

const PORT = process.env.PORT || 3000;
const REGION = process.env.AWS_REGION;
const BUCKET_NAME = process.env.BUCKET_NAME;
const TABLE_NAME = process.env.TABLE_NAME;

const ACCESS_KEY = process.env.AWS_ACCESS_KEY_ID;
const SECRET_KEY = process.env.AWS_SECRET_ACCESS_KEY;

if (
  !REGION ||
  !BUCKET_NAME ||
  !TABLE_NAME ||
  !ACCESS_KEY ||
  !SECRET_KEY
) {
  throw new Error("Missing AWS configuration. Check your .env file.");
}

// =====================================
// 2. AWS S3 CONNECTION
// =====================================

const s3 = new S3Client({
  region: REGION,
  credentials: {
    accessKeyId: ACCESS_KEY,
    secretAccessKey: SECRET_KEY
  }
});

// =====================================
// 3. AWS DYNAMODB CONNECTION
// =====================================

const dynamoClient = new DynamoDBClient({
  region: REGION,
  credentials: {
    accessKeyId: ACCESS_KEY,
    secretAccessKey: SECRET_KEY
  }
});

const db = DynamoDBDocumentClient.from(dynamoClient);

// =====================================
// 4. MIDDLEWARE
// =====================================

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(express.static(path.join(__dirname, "public")));

const upload = multer({
  storage: multer.memoryStorage(),

  limits: {
    fileSize: 5 * 1024 * 1024
  },

  fileFilter: (req, file, cb) => {

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp"
    ];

    if (!allowedTypes.includes(file.mimetype)) {
      return cb(new Error("Only JPG, PNG and WebP images are allowed"));
    }

    cb(null, true);
  }
});

// =====================================
// 5. UPLOAD IMAGE TO S3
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

  await s3.send(new PutObjectCommand({
    Bucket: BUCKET_NAME,
    Key: imageKey,
    Body: file.buffer,
    ContentType: file.mimetype
  }));

  return imageKey;
}

// =====================================
// 6. GENERATE TEMPORARY IMAGE URL
// =====================================

async function createImageURL(imageKey) {

  if (!imageKey) return "";

  return getSignedUrl(
    s3,

    new GetObjectCommand({
      Bucket: BUCKET_NAME,
      Key: imageKey
    }),

    { expiresIn: 3600 }
  );
}

// =====================================
// 7. ADD USER
// =====================================

app.post("/api/users", upload.single("image"), async (req, res) => {

  let imageKey = null;

  try {

    const { userId, name, email } = req.body;

    if (!userId?.trim() || !name?.trim() || !email?.trim()) {
      return res.status(400).json({
        message: "User ID, Name and Email are required"
      });
    }

    const userIdValue = userId.trim();

    // Check duplicate UserID
    const existing = await db.send(new GetCommand({
      TableName: TABLE_NAME,
      Key: { UserID: userIdValue }
    }));

    if (existing.Item) {
      return res.status(409).json({
        message: "This User ID already exists"
      });
    }

    // Upload image
    imageKey = await uploadImage(req.file);

    const user = {
      UserID: userIdValue,
      Name: name.trim(),
      Email: email.trim(),
      ImageKey: imageKey || ""
    };

    // Save user in DynamoDB
    await db.send(new PutCommand({
      TableName: TABLE_NAME,
      Item: user,
      ConditionExpression: "attribute_not_exists(UserID)"
    }));

    res.status(201).json({
      message: "User added successfully",
      user
    });

  } catch (error) {

    // Clean up uploaded image if database operation fails
    if (imageKey) {
      await s3.send(new DeleteObjectCommand({
        Bucket: BUCKET_NAME,
        Key: imageKey
      })).catch(console.error);
    }

    if (error.name === "ConditionalCheckFailedException") {
      return res.status(409).json({
        message: "This User ID already exists"
      });
    }

    console.error(error);

    res.status(500).json({
      message: "Unable to add user"
    });
  }
});

// =====================================
// 8. GET ALL USERS
// =====================================

app.get("/api/users", async (req, res) => {

  try {

    let users = [];
    let lastKey;

    do {

      const result = await db.send(new ScanCommand({
        TableName: TABLE_NAME,
        ExclusiveStartKey: lastKey
      }));

      users = users.concat(result.Items || []);

      lastKey = result.LastEvaluatedKey;

    } while (lastKey);

    // Generate S3 image URLs
    const formattedUsers = await Promise.all(

      users.map(async (user) => ({

        ...user,

        ImageURL: await createImageURL(user.ImageKey)

      }))

    );

    res.json(formattedUsers);

  } catch (error) {

    console.error(error);

    res.status(500).json({
      message: "Unable to fetch users"
    });
  }
});

// =====================================
// 9. GET SINGLE USER
// =====================================

app.get("/api/users/:id", async (req, res) => {

  try {

    const result = await db.send(new GetCommand({
      TableName: TABLE_NAME,
      Key: {
        UserID: req.params.id
      }
    }));

    if (!result.Item) {
      return res.status(404).json({
        message: "User not found"
      });
    }

    const user = {
      ...result.Item,
      ImageURL: await createImageURL(result.Item.ImageKey)
    };

    res.json(user);

  } catch (error) {

    console.error(error);

    res.status(500).json({
      message: "Unable to fetch user"
    });
  }
});

// =====================================
// 10. UPDATE USER
// =====================================

app.put("/api/users/:id", upload.single("image"), async (req, res) => {

  let newImageKey = null;

  try {

    const userId = req.params.id;
    const { name, email } = req.body;

    if (!name?.trim() || !email?.trim()) {
      return res.status(400).json({
        message: "Name and Email are required"
      });
    }

    const existing = await db.send(new GetCommand({
      TableName: TABLE_NAME,
      Key: { UserID: userId }
    }));

    if (!existing.Item) {
      return res.status(404).json({
        message: "User not found"
      });
    }

    const oldImageKey = existing.Item.ImageKey || "";

    // Upload replacement image if provided
    if (req.file) {
      newImageKey = await uploadImage(req.file);
    }

    const updatedUser = {
      UserID: userId,
      Name: name.trim(),
      Email: email.trim(),
      ImageKey: newImageKey || oldImageKey
    };

    await db.send(new PutCommand({
      TableName: TABLE_NAME,
      Item: updatedUser
    }));

    // Remove old image after successful update
    if (newImageKey && oldImageKey) {

      await s3.send(new DeleteObjectCommand({
        Bucket: BUCKET_NAME,
        Key: oldImageKey
      })).catch(console.error);

    }

    res.json({
      message: "User updated successfully",
      user: updatedUser
    });

  } catch (error) {

    if (newImageKey) {

      await s3.send(new DeleteObjectCommand({
        Bucket: BUCKET_NAME,
        Key: newImageKey
      })).catch(console.error);

    }

    console.error(error);

    res.status(500).json({
      message: "Unable to update user"
    });
  }
});

// =====================================
// 11. DELETE USER
// =====================================

app.delete("/api/users/:id", async (req, res) => {

  try {

    const result = await db.send(new GetCommand({
      TableName: TABLE_NAME,
      Key: {
        UserID: req.params.id
      }
    }));

    if (!result.Item) {
      return res.status(404).json({
        message: "User not found"
      });
    }

    await db.send(new DeleteCommand({
      TableName: TABLE_NAME,
      Key: {
        UserID: req.params.id
      }
    }));

    // Delete associated image
    if (result.Item.ImageKey) {

      await s3.send(new DeleteObjectCommand({
        Bucket: BUCKET_NAME,
        Key: result.Item.ImageKey
      })).catch(console.error);

    }

    res.json({
      message: "User deleted successfully"
    });

  } catch (error) {

    console.error(error);

    res.status(500).json({
      message: "Unable to delete user"
    });
  }
});

// =====================================
// 12. ERROR HANDLING
// =====================================

app.use((err, req, res, next) => {

  console.error(err);

  res.status(400).json({
    message: err.message || "Request failed"
  });

});

// =====================================
// 13. START SERVER
// =====================================

app.listen(PORT, "127.0.0.1", () => {

  console.log("--------------------------------");
  console.log("User Management System Started");
  console.log(`Server: http://localhost:${PORT}`);
  console.log("AWS Region:", REGION);
  console.log("S3 Bucket:", BUCKET_NAME);
  console.log("DynamoDB Table:", TABLE_NAME);
  console.log("--------------------------------");

});
