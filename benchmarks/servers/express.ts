import express from "express";
import { CreateUser, port, ready } from "./schema";

const app = express();
app.use(express.json());
app.get("/hello", (_req, res) => {
    res.json({ message: "hello" });
});
app.post("/users", (req, res) => {
    const result = CreateUser.safeParse(req.body);
    if (!result.success) {
        res.status(400).json({ error: "Validation failed" });
        return;
    }
    res.status(201).json({ id: 1, ...result.data });
});
app.listen(port, "127.0.0.1", ready);
