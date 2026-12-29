
const API_URL = "/api/users";

// =====================================
// 1. DOM ELEMENTS
// =====================================

const userForm = document.getElementById("userForm");
const userList = document.getElementById("userList");
const loader = document.getElementById("loader");
const message = document.getElementById("message");

const submitBtn = document.getElementById("submitBtn");
const cancelEditBtn = document.getElementById("cancelEditBtn");

const userIdInput = document.getElementById("userid");
const nameInput = document.getElementById("name");
const emailInput = document.getElementById("email");
const imageInput = document.getElementById("image");
const searchInput = document.getElementById("search");
const refreshBtn = document.getElementById("refreshBtn");

let users = [];
let editingUserId = null;
let messageTimer = null;

const DEFAULT_IMAGE =
    "https://placehold.co/55x55?text=User";

// =====================================
// 2. SHOW LOADER
// =====================================

function showLoader(show) {
    loader.hidden = !show;
}

// =====================================
// 3. SHOW MESSAGE
// =====================================

function showMessage(text, type = "success") {

    clearTimeout(messageTimer);

    message.textContent = text;
    message.className = `alert alert-${type}`;
    message.hidden = false;

    messageTimer = setTimeout(() => {
        message.hidden = true;
    }, 4000);
}

// =====================================
// 4. API RESPONSE HANDLER
// =====================================

async function handleResponse(response) {

    const contentType =
        response.headers.get("content-type") || "";

    let result = {};

    if (contentType.includes("application/json")) {
        result = await response.json();
    } else {
        const text = await response.text();
        result = { message: text };
    }

    if (!response.ok) {
        throw new Error(
            result.message || `Server error: ${response.status}`
        );
    }

    return result;
}

// =====================================
// 5. NORMALIZE USER DATA
// =====================================

function normalizeUser(user) {

    return {
        UserID: String(
            user.UserID ?? user.userId ?? user.userid ?? ""
        ),

        Name: String(
            user.Name ?? user.name ?? ""
        ),

        Email: String(
            user.Email ?? user.email ?? ""
        ),

        ImageURL:
            user.ImageURL ??
            user.imageURL ??
            user.imageUrl ??
            user.imageurl ??
            ""
    };
}

// =====================================
// 6. RESET FORM
// =====================================

function resetForm() {

    userForm.reset();

    editingUserId = null;

    userIdInput.disabled = false;

    submitBtn.textContent = "➕ Add User";

    cancelEditBtn.hidden = true;
}

// =====================================
// 7. ADD OR UPDATE USER
// =====================================

userForm.addEventListener("submit", async function(event) {

    event.preventDefault();

    if (submitBtn.disabled) return;

    const userId = userIdInput.value.trim();
    const name = nameInput.value.trim();
    const email = emailInput.value.trim();

    const image = imageInput.files[0];

    if (!userId || !name || !email) {

        showMessage(
            "Please fill User ID, Name and Email.",
            "warning"
        );

        return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {

        showMessage("Please enter a valid email address.", "warning");

        return;
    }

    if (image) {

        const allowedTypes = [
            "image/jpeg",
            "image/png",
            "image/webp"
        ];

        if (!allowedTypes.includes(image.type)) {

            showMessage(
                "Only JPG, PNG and WEBP images are allowed.",
                "warning"
            );

            return;
        }

        if (image.size > 5 * 1024 * 1024) {

            showMessage(
                "Image size must not exceed 5 MB.",
                "warning"
            );

            return;
        }
    }

    showLoader(true);
    submitBtn.disabled = true;

    try {

        const formData = new FormData();

        formData.append("name", name);
        formData.append("email", email);

        if (!editingUserId) {
            formData.append("userId", userId);
        }

        if (image) {
            formData.append("image", image);
        }

        const url = editingUserId
            ? `${API_URL}/${encodeURIComponent(editingUserId)}`
            : API_URL;

        const response = await fetch(url, {
            method: editingUserId ? "PUT" : "POST",
            body: formData
        });

        const result = await handleResponse(response);

        showMessage(
            result.message || "Operation completed successfully!"
        );

        resetForm();

        await getUsers();

    } catch (error) {

        console.error("Form Error:", error);

        showMessage(error.message, "danger");

    } finally {

        showLoader(false);
        submitBtn.disabled = false;
    }

});

// =====================================
// 8. GET ALL USERS
// =====================================

async function getUsers() {

    showLoader(true);

    try {

        const response = await fetch(API_URL);

        const result = await handleResponse(response);

        const data = Array.isArray(result)
            ? result
            : result.users ?? result.Items ?? [];

        if (!Array.isArray(data)) {
            throw new Error("Invalid users response from server.");
        }

        users = data.map(normalizeUser);

        displayUsers(users);

    } catch (error) {

        console.error("Get Users Error:", error);

        userList.textContent =
            "Unable to load users. Please try again.";

        showMessage(error.message, "danger");

    } finally {

        showLoader(false);
    }
}

// =====================================
// 9. DISPLAY USERS
// =====================================

function displayUsers(data) {

    userList.replaceChildren();

    if (!data.length) {

        const empty = document.createElement("p");

        empty.className = "text-center text-muted";
        empty.textContent = "No users found.";

        userList.appendChild(empty);

        return;
    }

    data.forEach(user => {

        const card = document.createElement("div");
        card.className = "user-card";

        const info = document.createElement("div");
        info.className = "user-info";

        // Profile image

        const img = document.createElement("img");

        img.alt = `${user.Name || "User"} profile image`;
        img.src = user.ImageURL || DEFAULT_IMAGE;

        img.onerror = function() {
            this.onerror = null;
            this.src = DEFAULT_IMAGE;
        };

        // User details

        const details = document.createElement("div");
        details.className = "user-details";

        const title = document.createElement("h6");
        title.textContent = user.Name;

        const id = document.createElement("small");
        id.textContent = `ID: ${user.UserID}`;

        const email = document.createElement("div");
        email.textContent = user.Email;

        details.append(title, id, email);

        info.append(img, details);

        // Action buttons

        const actions = document.createElement("div");
        actions.className = "user-actions";

        const editButton = document.createElement("button");

        editButton.type = "button";
        editButton.className = "btn btn-success btn-sm";
        editButton.textContent = "Edit";

        editButton.addEventListener("click", () => {
            editUser(user.UserID);
        });

        const deleteButton = document.createElement("button");

        deleteButton.type = "button";
        deleteButton.className = "btn btn-danger btn-sm";
        deleteButton.textContent = "Delete";

        deleteButton.addEventListener("click", () => {
            deleteUser(user.UserID);
        });

        actions.append(editButton, deleteButton);

        card.append(info, actions);

        userList.appendChild(card);
    });
}

// =====================================
// 10. EDIT USER
// =====================================

function editUser(userId) {

    const user = users.find(
        item => item.UserID === String(userId)
    );

    if (!user) {

        showMessage("User not found.", "warning");

        return;
    }

    userIdInput.value = user.UserID;
    userIdInput.disabled = true;

    nameInput.value = user.Name;
    emailInput.value = user.Email;

    imageInput.value = "";

    editingUserId = user.UserID;

    submitBtn.textContent = "Update User";

    cancelEditBtn.hidden = false;

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });
}

// =====================================
// 11. CANCEL EDIT
// =====================================

cancelEditBtn.addEventListener("click", resetForm);

// =====================================
// 12. DELETE USER
// =====================================

async function deleteUser(userId) {

    const confirmed = confirm(
        `Are you sure you want to delete user ${userId}?`
    );

    if (!confirmed) return;

    showLoader(true);

    try {

        const response = await fetch(
            `${API_URL}/${encodeURIComponent(userId)}`,
            {
                method: "DELETE"
            }
        );

        const result = await handleResponse(response);

        showMessage(
            result.message || "User deleted successfully."
        );

        if (editingUserId === userId) {
            resetForm();
        }

        await getUsers();

    } catch (error) {

        console.error("Delete Error:", error);

        showMessage(error.message, "danger");

    } finally {

        showLoader(false);
    }
}

// =====================================
// 13. SEARCH USERS
// =====================================

searchInput.addEventListener("input", function() {

    const value = this.value.trim().toLowerCase();

    const filteredUsers = users.filter(user => {

        return (
            user.UserID.toLowerCase().includes(value) ||
            user.Name.toLowerCase().includes(value) ||
            user.Email.toLowerCase().includes(value)
        );

    });

    displayUsers(filteredUsers);
});

// =====================================
// 14. REFRESH USERS
// =====================================

refreshBtn.addEventListener("click", getUsers);

// =====================================
// 15. INITIAL LOAD
// =====================================

getUsers();
