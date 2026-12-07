import { randomUUID } from "node:crypto";

// Never send the password hash to the client.
export function publicUser(user) {
  if (!user) return null;
  return {
    id: String(user.id ?? user._id),
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt || null,
  };
}

// Local runs without a database keep users in memory (resets on restart).
export function createMemoryStore() {
  const byId = new Map();
  const byEmail = new Map();
  return {
    async create({ name, email, passwordHash, role }) {
      const user = {
        id: randomUUID(),
        name,
        email,
        passwordHash,
        role,
        createdAt: new Date().toISOString(),
      };
      byId.set(user.id, user);
      byEmail.set(email, user);
      return user;
    },
    async findByEmail(email) {
      return byEmail.get(email) || null;
    },
    async findById(id) {
      return byId.get(String(id)) || null;
    },
    async update(id, patch) {
      const user = byId.get(String(id));
      if (!user) return null;
      Object.assign(user, patch);
      return user;
    },
  };
}

export function createMongooseStore(User) {
  return {
    async create(data) {
      const user = await User.create(data);
      return user.toObject();
    },
    async findByEmail(email) {
      return (await User.findOne({ email }).lean()) || null;
    },
    async findById(id) {
      // A malformed id from an old token should read as "no such user",
      // not blow up with a cast error.
      if (!/^[a-f\d]{24}$/i.test(String(id))) return null;
      return (await User.findById(id).lean()) || null;
    },
    async update(id, patch) {
      return (
        (await User.findByIdAndUpdate(id, patch, {
          new: true,
          runValidators: true,
        }).lean()) || null
      );
    },
  };
}
