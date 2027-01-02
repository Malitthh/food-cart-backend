import { APPLICANTS } from '../access.js';
import { AppError, conflict, invalidField } from '../errors.js';
import { whyWeak } from '../rules/passwords.js';
import { isDuplicate } from '../store/types.js';
import { locateAddress } from './locate.js';

function refuseWeak(field, password, owner) {
  const why = whyWeak(password, owner);
  if (why) throw invalidField(field, `${why}. Three or four words that do not belong together are strong.`);
}

const wrongLogin = () => new AppError('WRONG_LOGIN', 'The email or the password is not right.');

/** Sign-up, login and a person's own profile. */
export function createAccountService({ store, passwords, clock, applications }) {
  /** Shared with the admin service. A role that needs papers starts closed, whoever calls. */
  async function createUser({ name, email, password, role, phone = '', ...more }, begin = async () => {}) {
    refuseWeak('password', password, { name, email });
    try {
      const passwordHash = await passwords.hash(password);
      return await store.transaction(async (tx) => {
        const user = await tx.users.insert({
          name,
          email,
          passwordHash,
          role,
          phone,
          approved: !APPLICANTS.includes(role),
          address: null,
          business: null,
          plus: { active: false, until: null },
          favourites: [],
          menus: [],
          active: true,
          sessionVersion: 1,
          createdAt: clock(),
          ...more,
        });
        await begin(tx, user);
        return user;
      });
    } catch (error) {
      if (isDuplicate(error)) throw conflict('There is already an account with this email.');
      throw error;
    }
  }

  return {
    createUser,

    /** People choose how they come in, and everybody but a customer begins with an empty application. */
    signup: ({ as, ...input }) =>
      createUser({ ...input, role: as }, async (tx, user) => {
        if (!user.approved) await applications.start(tx, user);
      }),

    async login({ email, password }) {
      const user = await store.users.findOne({ email });
      const correct = await passwords.verify(password, user?.passwordHash);
      if (!correct || !user.active) throw wrongLogin();
      return user;
    },

    /** The account behind a session, or null when the session has ended. */
    async findBySession({ userId, version }) {
      const user = await store.users.findOne({ _id: userId });
      return user?.active && user.sessionVersion === version ? user : null;
    },

    async updateProfile(user, changes) {
      const address = changes.address && { address: locateAddress(changes.address) };
      return store.users.update({ _id: user._id }, { $set: { ...changes, ...address } });
    },

    saveBusiness: async (user, business) =>
      (await store.users.update({ _id: user._id }, { $set: { business } })).business,

    async changePassword(user, { current, next }) {
      if (!(await passwords.verify(current, user.passwordHash))) {
        throw invalidField('current', 'This is not your current password');
      }
      refuseWeak('next', next, user);
      const passwordHash = await passwords.hash(next);
      return store.users.update({ _id: user._id }, { $set: { passwordHash }, $inc: { sessionVersion: 1 } });
    },
  };
}
