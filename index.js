const express = require("express");
const cors = require("cors");
const mongoose = require("mongoose");
require("dotenv").config();
const bcrypt = require("bcrypt");

const app = express();
const PORT = process.env.PORT || 5000;

// CORS configuration to allow credentials and specific origin
const corsOptions = {
  origin: "http://localhost:5173", // Change to your frontend URL in production
  credentials: true,
};
app.use(cors(corsOptions));

app.use(express.json());

// MongoDB কানেকশন
mongoose
  .connect(process.env.MONGO_URI)
  .then(() => console.log("MongoDB connected"))
  .catch((err) => console.error("MongoDB connection error:", err));

// TEMP: Drop the obsolete username index if it exists
mongoose.connection.on("open", async () => {
  try {
    const indexes = await mongoose.connection.db.collection("users").indexes();
    if (indexes.some((idx) => idx.name === "username_1")) {
      await mongoose.connection.db.collection("users").dropIndex("username_1");
      console.log("Dropped obsolete username_1 index from users collection.");
    }
  } catch (err) {
    console.log("No username_1 index to drop or error occurred:", err.message);
  }
});

// Recipe Schema & Model
const recipeSchema = new mongoose.Schema({
  image: String,
  title: { type: String, required: true },
  ingredients: { type: String, required: true },
  instructions: { type: String, required: true },
  cuisine: String,
  prepTime: Number,
  categories: [String],
  likeCount: { type: Number, default: 0 },
  userEmail: { type: String, required: true },
});

const Recipe = mongoose.model("Recipe", recipeSchema);

// User Schema & Model
const userSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true },
  name: String,
  photoURL: String,
  password: String,
  authType: String,
});

const User = mongoose.model("User", userSchema);

// GET - Top 6 রেসিপি likeCount অনুযায়ী
app.get("/api/recipes/top-liked", async (req, res) => {
  try {
    const topRecipes = await Recipe.find().sort({ likeCount: -1 }).limit(6);
    res.status(200).json(topRecipes);
  } catch (err) {
    console.error("Failed to fetch top liked recipes:", err);
    res.status(500).json({ message: "Failed to fetch recipes" });
  }
});

// POST - New Recipe Addition
app.post("/api/recipes", async (req, res) => {
  try {
    const {
      image,
      title,
      ingredients,
      instructions,
      cuisine,
      prepTime,
      categories,
      likeCount,
      userEmail,
    } = req.body;

    if (!title || !ingredients || !instructions || !userEmail) {
      return res
        .status(400)
        .json({ message: "Please fill all required fields" });
    }

    const newRecipe = new Recipe({
      image,
      title,
      ingredients,
      instructions,
      cuisine,
      prepTime,
      categories,
      likeCount: likeCount || 0,
      userEmail,
    });

    await newRecipe.save();
    res
      .status(201)
      .json({ message: "Recipe added successfully", recipe: newRecipe });
  } catch (error) {
    console.error("Error adding recipe:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// GET - All Recipes
app.get("/api/recipes", async (req, res) => {
  try {
    const recipes = await Recipe.find();
    // Add 'likes' alias for frontend compatibility
    const recipesWithLikes = recipes.map((r) => ({
      ...r.toObject(),
      likes: r.likeCount,
    }));
    res.status(200).json(recipesWithLikes);
  } catch (error) {
    console.error("Error fetching recipes:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// GET - Monitored route to fetch a single recipe by ID
app.get("/api/recipes/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid recipe ID" });
    }

    const recipe = await Recipe.findById(id);

    if (!recipe) {
      return res.status(404).json({ message: "Recipe not found" });
    }

    // Add 'likes' alias for frontend compatibility
    const recipeWithLikes = { ...recipe.toObject(), likes: recipe.likeCount };
    res.status(200).json(recipeWithLikes);
  } catch (error) {
    console.error("Error fetching recipe by ID:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// GET - user's recipes by email
app.get("/api/my-recipes", async (req, res) => {
  try {
    const { email } = req.query;
    if (!email) return res.status(400).json({ message: "Email is required" });

    const recipes = await Recipe.find({ userEmail: email });
    res.status(200).json(recipes);
  } catch (error) {
    console.error("Error fetching user's recipes:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// PUT - Resipe Update (only if owner)
app.put("/api/recipes/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { userEmail } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid recipe ID" });
    }

    const recipe = await Recipe.findById(id);
    if (!recipe) return res.status(404).json({ message: "Recipe not found" });

    if (recipe.userEmail !== userEmail) {
      return res
        .status(403)
        .json({ message: "You are not authorized to update this recipe" });
    }

    const updateData = { ...req.body };
    delete updateData.userEmail; // ইউজারের email পরিবর্তন করতে দিও না

    const updatedRecipe = await Recipe.findByIdAndUpdate(id, updateData, {
      new: true,
    });
    res
      .status(200)
      .json({ message: "Recipe updated successfully", recipe: updatedRecipe });
  } catch (error) {
    console.error("Error updating recipe:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// DELETE - Recipe Deletion (only if owner)
app.delete("/api/recipes/:id", async (req, res) => {
  try {
    const { id } = req.params;
    // Accept userEmail from either query or body for flexibility
    let userEmail = req.query.userEmail;
    if (!userEmail && req.body && req.body.userEmail) {
      userEmail = req.body.userEmail;
    }
    if (!userEmail)
      return res.status(400).json({ message: "User email is required" });
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid recipe ID" });
    }

    const recipe = await Recipe.findById(id);
    if (!recipe) return res.status(404).json({ message: "Recipe not found" });

    if (recipe.userEmail !== userEmail) {
      return res
        .status(403)
        .json({ message: "You are not authorized to delete this recipe" });
    }

    await Recipe.findByIdAndDelete(id);
    res.status(200).json({ message: "Recipe deleted successfully" });
  } catch (error) {
    console.error("Error deleting recipe:", error);
    res.status(500).json({ message: "Server error" });
  }
});

// PUT - Like বাড়ানো
app.put("/api/recipes/:id/like", async (req, res) => {
  try {
    const { id } = req.params;
    let userEmail = req.body.userEmail;

    // Support both JSON and urlencoded (in case client sends as string)
    if (
      !userEmail &&
      req.headers["content-type"] === "application/x-www-form-urlencoded"
    ) {
      userEmail = req.body["userEmail"];
    }

    // Final check for userEmail
    if (
      !userEmail ||
      typeof userEmail !== "string" ||
      userEmail.trim() === ""
    ) {
      return res.status(400).json({ message: "User email is required" });
    }
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid recipe ID" });
    }

    // Prevent user from liking their own recipe
    const recipe = await Recipe.findById(id);
    if (!recipe) return res.status(404).json({ message: "Recipe not found" });
    if (recipe.userEmail === userEmail) {
      return res
        .status(403)
        .json({ message: "You cannot like your own recipe" });
    }

    // Use atomic update to increment likeCount
    const updatedRecipe = await Recipe.findByIdAndUpdate(
      id,
      { $inc: { likeCount: 1 } },
      { new: true }
    );
    if (!updatedRecipe)
      return res.status(404).json({ message: "Recipe not found" });

    res.status(200).json({
      ...updatedRecipe.toObject(),
      likes: updatedRecipe.likeCount, // alias for frontend
    });
  } catch (error) {
    res.status(500).json({ message: "Something went wrong" });
  }
});

// ✅ GET: সমস্ত ইউজার দেখানোর রুট
app.get("/api/users", async (req, res) => {
  try {
    const users = await User.find();

    // যদি কোনো ইউজার না থাকে
    if (users.length === 0) {
      return res.status(404).json({ message: "No users found" });
    }

    res.status(200).json(users);
  } catch (error) {
    console.error("❌ Error fetching users:", error);
    res.status(500).json({ message: "Server error while fetching users" });
  }
});

// POST - নতুন ইউজার রেজিস্টার করা (গুগল / ম্যানুয়াল উভয়)
app.post("/api/users", async (req, res) => {
  let { name, photoURL, email, password, method } = req.body;
  // Normalize email
  if (typeof email === "string") {
    email = email.trim().toLowerCase();
  }
  // Trim photoURL as well
  if (typeof photoURL === "string") {
    photoURL = photoURL.trim();
  }
  // Extra logging for debugging registration issues
  console.log("Register request body:", { ...req.body, email, photoURL });

  try {
    // Check for missing fields and log them for debugging
    if (!email) {
      console.log("Registration error: Email is required");
      return res.status(400).json({ message: "Email is required" });
    }
    if (!name || typeof name !== "string" || name.trim() === "") {
      console.log("Registration error: Name is required");
      return res.status(400).json({ message: "Name is required" });
    }
    if (!photoURL || typeof photoURL !== "string" || photoURL.trim() === "") {
      console.log("Registration error: Photo URL is required");
      return res.status(400).json({ message: "Photo URL is required" });
    }
    if (!method || (method !== "manual" && method !== "google")) {
      console.log(
        "Registration error: Registration method is required (manual or google)"
      );
      return res.status(400).json({
        message: "Registration method is required (manual or google)",
      });
    }

    const existingUser = await User.findOne({ email });
    console.log("Existing user:", existingUser);
    if (existingUser) {
      console.log("Registration error: User already exists");
      return res.status(400).json({ message: "User already exists" });
    }

    if (method === "google") {
      try {
        console.log("Attempting to create Google user...");
        const user = await User.create({
          name,
          photoURL,
          email,
          authType: "google",
        });
        console.log("Google user created:", user);
        return res.status(201).json({ message: "Google user created", user });
      } catch (err) {
        console.error("Error creating Google user:", err);
        if (err.code === 11000) {
          return res.status(400).json({ message: "Email already exists" });
        }
        return res.status(500).json({ message: "User creation failed" });
      }
    }

    if (method === "manual") {
      if (!password) {
        console.log("Registration error: Password is required");
        return res.status(400).json({ message: "Password is required" });
      }
      if (password.length < 6) {
        console.log(
          "Registration error: Password must be at least 6 characters long."
        );
        return res
          .status(400)
          .json({ message: "Password must be at least 6 characters long." });
      }
      if (!/[A-Z]/.test(password)) {
        console.log(
          "Registration error: Password must contain at least one uppercase letter."
        );
        return res.status(400).json({
          message: "Password must contain at least one uppercase letter.",
        });
      }
      if (!/[a-z]/.test(password)) {
        console.log(
          "Registration error: Password must contain at least one lowercase letter."
        );
        return res.status(400).json({
          message: "Password must contain at least one lowercase letter.",
        });
      }
      try {
        const hashedPassword = await bcrypt.hash(password, 10);
        console.log("Attempting to create manual user with:", {
          name,
          photoURL,
          email,
          password: hashedPassword,
          authType: "manual",
        });
        const user = await User.create({
          name,
          photoURL,
          email,
          password: hashedPassword,
          authType: "manual",
        });
        console.log("Manual user created:", user);
        return res.status(201).json({ message: "Manual user created", user });
      } catch (err) {
        console.error("Error creating manual user:", err);
        if (err.code === 11000) {
          return res.status(400).json({ message: "Email already exists" });
        }
        return res.status(500).json({ message: "User creation failed" });
      }
    }

    return res.status(400).json({ message: "Invalid method" });
  } catch (error) {
    console.error("Error registering user:", error);
    return res.status(500).json({ message: "User creation failed" });
  }
});

app.post("/api/users/login", async (req, res) => {
  const { email, password, method } = req.body;
  if (!email) return res.status(400).json({ message: "Email is required" });
  try {
    const user = await User.findOne({ email });
    if (!user) return res.status(404).json({ message: "User not found" });
    if (method === "google") {
      return res.status(200).json({ message: "Google login successful", user });
    }
    if (password) {
      const isPasswordValid = await bcrypt.compare(
        password,
        user.password || ""
      );
      if (!isPasswordValid)
        return res.status(401).json({ message: "Invalid password" });
      return res.status(200).json({ message: "Manual login successful", user });
    }
    return res
      .status(400)
      .json({ message: "Invalid login method or missing password" });
  } catch (error) {
    res.status(500).json({ message: "Login failed", error: error.message });
  }
});

// GET all users for login testing/Admin
app.get("/api/users/login", async (req, res) => {
  try {
    const users = await User.find();
    res.status(200).json(users);
  } catch (error) {
    res
      .status(500)
      .json({ message: "Failed to fetch users", error: error.message });
  }
});

// Alias registration route for compatibility
app.post("/api/users/register", async (req, res) => {
  // Forward to the main registration logic
  req.url = "/api/users";
  app._router.handle(req, res);
});

// Root route for health check or welcome message
app.get("/", (req, res) => {
  res.status(200).json({ message: "Recipe Book App Server is running!" });
});

// GET - Single user by email (query param)
app.get("/api/users/by-email", async (req, res) => {
  const { email } = req.query;
  if (!email) return res.status(400).json({ message: "Email is required" });
  try {
    const user = await User.findOne({ email });
    if (!user) return res.status(404).json({ message: "User not found" });
    res.status(200).json(user);
  } catch (error) {
    res
      .status(500)
      .json({ message: "Failed to fetch user", error: error.message });
  }
});

// GET - All recipes by category (query param)
app.get("/api/recipes/by-category", async (req, res) => {
  const { category } = req.query;
  if (!category)
    return res.status(400).json({ message: "Category is required" });
  try {
    const recipes = await Recipe.find({ categories: category });
    res.status(200).json(recipes);
  } catch (error) {
    res
      .status(500)
      .json({ message: "Failed to fetch recipes", error: error.message });
  }
});

// GET - All recipes by cuisine (query param)
app.get("/api/recipes/by-cuisine", async (req, res) => {
  const { cuisine } = req.query;
  if (!cuisine) return res.status(400).json({ message: "Cuisine is required" });
  try {
    const recipes = await Recipe.find({ cuisine });
    res.status(200).json(recipes);
  } catch (error) {
    res
      .status(500)
      .json({ message: "Failed to fetch recipes", error: error.message });
  }
});

// server start
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
