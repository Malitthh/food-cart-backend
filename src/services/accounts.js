import { AppError, conflict, invalidField } from '../errors.js';
import { isDuplicate } from '../store/types.js';

const wrongLogin = () => new AppError('WRONG_LOGIN', 'The email or the password is not right.');

/** Sign-up, login and a person's own profile. */
export function createAccountService({ store, passwords, clock }) {
  /** Shared with the admin service. Callers choose the role; people never do. */
  async function createUser({ name, email, password, role, phone = '' }) {
    try {
      return await store.users.insert({
        name,
        email,
        passwordHash: await passwords.hash(password),
        role,
        phone,
        address: null,
        favourites: [],
        active: true,
        sessionVersion: 1,
        createdAt: clock(),
      });
    } catch (error) {
      if (isDuplicate(error)) throw conflict('There is already an account with this email.');
      throw error;
    }
  }

  return {
    createUser,

    signup: (input) => createUser({ ...input, role: 'customer' }),

    async login({ email, password }) {
      const user = await store.users.findOne({ email });
      const correct = await passwords.verify(password, user?.passwordHash);
      if (!correct || !user.active) throw wrongLogin();
      return user;
    },

    /** The account behind a session, or null when the session has ended. */
    async findBySession({ userId, sessionVersion }) {
      const user = await store.users.findOne({ _id: userId });
      return user?.active && user.sessionVersion === sessionVersion ? user : null;
    },

    updateProfile: (user, changes) => store.users.update({ _id: user._id }, { $set: changes }),

    async changePassword(user, { current, next }) {
      if (!(await passwords.verify(current, user.passwordHash))) {
        throw invalidField('current', 'This is not your current password');
      }
      const passwordHash = await passwords.hash(next);
      return store.users.update({ _id: user._id }, { $set: { passwordHash }, $inc: { sessionVersion: 1 } });
    },
  };
}
