
const API_URL = "/api/users";

const userForm = document.getElementById("userForm");
const userList = document.getElementById("userList");
const loader = document.getElementById("loader");
const message = document.getElementById("message");

const submitBtn = document.getElementById("submitBtn");
const cancelEditBtn = document.getElementById("cancelEditBtn");

let users = [];
let editingUserId = null;


// =====================================
// 1. SHOW LOADER
// =====================================

function showLoader(show) {
    loader.hidden = !show;
}


// =====================================
// 2. SHOW MESSAGE
// =====================================

function showMessage(text, type = "success") {

    message.textContent = text;
    message.className = `alert alert-${type}`;
    message.hidden = false;

    setTimeout(() => {
        message.hidden = true;
    }, 4000);
}


// =====================================
// 3. RESET FORM
// =====================================

function resetForm() {

    userForm.reset();

    editingUserId = null;

    document.getElementById("userid").disabled = false;

    submitBtn.textContent = "➕ Add User";

    cancelEditBtn.hidden = true;
}


// =====================================
// 4. ADD OR UPDATE USER
// =====================================

userForm.addEventListener("submit", async function(event) {

    event.preventDefault();

    const userId = document.getElementById("userid").value.trim();
    const name = document.getElementById("name").value.trim();
    const email = document.getElementById("email").value.trim();

    const image = document.getElementById("image").files[0];

    // Validate fields
    if (!userId || !name || !email) {

        showMessage(
            "Please fill User ID, Name and Email.",
            "warning"
        );

        return;
    }

    // Validate image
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

        let response;

        if (editingUserId) {

            // =================================
            // UPDATE USER
            // =================================

            const formData = new FormData();

            formData.append("name", name);
            formData.append("email", email);

            if (image) {
                formData.append("image", image);
            }

            response = await fetch(
                `${API_URL}/${encodeURIComponent(editingUserId)}`,
                {
                    method: "PUT",
                    body: formData
                }
            );

        } else {

            // =================================
            // ADD NEW USER
            // =================================

            const formData = new FormData();

            // IMPORTANT:
            // These names must match server.js
            formData.append("userId", userId);
            formData.append("name", name);
            formData.append("email", email);

            if (image) {
                formData.append("image", image);
            }

            response = await fetch(API_URL, {
                method: "POST",
                body: formData
            });

        }

        const result = await response.json();

        if (!response.ok) {

            throw new Error(
                result.message || "Request failed."
            );

        }

        showMessage(
            result.message || "Operation successful!",
            "success"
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
// 5. GET ALL USERS
// =====================================

async function getUsers() {

    showLoader(true);

    try {

        const response = await fetch(API_URL);

        const result = await response.json();

        if (!response.ok) {

            throw new Error(
                result.message || "Unable to fetch users."
            );

        }

        // Support both array and object responses
        users = Array.isArray(result)
            ? result
            : (result.users || []);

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
// 6. DISPLAY USERS
// =====================================

function displayUsers(data) {

    userList.replaceChildren();

    if (data.length === 0) {

        const empty = document.createElement("p");

        empty.className = "text-center text-muted";

        empty.textContent = "No users found.";

        userList.appendChild(empty);

        return;
    }

    data.forEach(user => {

        const card = document.createElement("div");

        card.className = "user-card";


        // User information
        const info = document.createElement("div");

        info.className = "user-info";


        // Profile image
        const img = document.createElement("img");

        img.alt = "User profile image";

        img.src =
            user.ImageURL ||
            "https://placehold.co/55x55?text=User";

        img.onerror = function() {

            this.src =
                "https://placehold.co/55x55?text=User";

        };


        // User details
        const details = document.createElement("div");

        details.className = "user-details";


        const title = document.createElement("h6");

        title.textContent = user.Name || "";


        const id = document.createElement("small");

        id.textContent = `ID: ${user.UserID || ""}`;


        const email = document.createElement("div");

        email.textContent = user.Email || "";


        details.append(title, id, email);

        info.append(img, details);


        // Action buttons
        const actions = document.createElement("div");

        actions.className = "user-actions";


        // Edit button
        const editButton = document.createElement("button");

        editButton.className = "btn btn-success btn-sm";

        editButton.textContent = "Edit";

        editButton.addEventListener("click", () => {

            editUser(user.UserID);

        });


        // Delete button
        const deleteButton = document.createElement("button");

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
// 7. EDIT USER
// =====================================

function editUser(userId) {

    const user = users.find(
        item => item.UserID === userId
    );

    if (!user) return;

    document.getElementById("userid").value =
        user.UserID;

    document.getElementById("userid").disabled = true;

    document.getElementById("name").value =
        user.Name;

    document.getElementById("email").value =
        user.Email;

    document.getElementById("image").value = "";

    editingUserId = userId;

    submitBtn.textContent = "Update User";

    cancelEditBtn.hidden = false;

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });

}


// =====================================
// 8. CANCEL EDIT
// =====================================

cancelEditBtn.addEventListener("click", resetForm);


// =====================================
// 9. DELETE USER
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

        const result = await response.json();

        if (!response.ok) {

            throw new Error(
                result.message || "Delete failed."
            );

        }

        showMessage(
            result.message || "User deleted successfully."
        );

        await getUsers();

    } catch (error) {

        console.error("Delete Error:", error);

        showMessage(error.message, "danger");

    } finally {

        showLoader(false);

    }

}


// =====================================
// 10. SEARCH USERS
// =====================================

document.getElementById("search").addEventListener(
    "input",
    function() {

        const value = this.value.toLowerCase();

        const filteredUsers = users.filter(user => {

            return (

                (user.UserID || "")
                    .toLowerCase()
                    .includes(value) ||

                (user.Name || "")
                    .toLowerCase()
                    .includes(value) ||

                (user.Email || "")
                    .toLowerCase()
                    .includes(value)

            );

        });

        displayUsers(filteredUsers);

    }
);


// =====================================
// 11. REFRESH USERS
// =====================================

document.getElementById("refreshBtn").addEventListener(
    "click",
    getUsers
);


// =====================================
// 12. INITIAL LOAD
// =====================================

getUsers();
