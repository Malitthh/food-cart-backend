import { AppError, conflict, notFound } from '../errors.js';
import { contains, findPage } from './lists.js';

function stopsBeingAdmin(user, { role = 'admin', active = true }) {
  return user.role === 'admin' && user.active && (role !== 'admin' || !active);
}

/** Accounts and roles, for admins. */
export function createUserService({ store, accounts, photos }) {
  async function refuseLastAdmin(tx, id) {
    // Two admins removing each other at the same time read different rows. Writing one shared row makes them clash.
    await tx.counters.update({ _id: 'admins' }, { $inc: { value: 1 } });
    const others = await tx.users.count({ role: 'admin', active: true, _id: { $ne: id } });
    if (others === 0) throw conflict('This is the last active admin. Make another one first.');
  }

  return {
    async list({ q, role, ...paging }) {
      const text = q && contains(q);
      const filter = { ...(text && { $or: [{ name: text }, { email: text }] }), ...(role && { role }) };
      const found = await findPage(store.users, filter, { ...paging, sort: { name: 1 } });
      const farms = await store.farms.find({ _id: { $in: found.rows.map(({ _id }) => _id) } });
      const names = new Map(farms.map((farm) => [String(farm._id), farm.name]));
      const rows = found.rows.map((user) => {
        const partner = names.get(String(user._id)) ?? user.business?.name;
        return { ...user, partner: partner ? { name: partner } : null };
      });
      return { ...found, rows };
    },

    create: (input) => accounts.createUser(input),

    edit: (admin, id, changes) =>
      store.transaction(async (tx) => {
        const user = await tx.users.findOne({ _id: id });
        if (!user) throw notFound('The user');
        const isSelf = String(user._id) === String(admin._id);
        if (isSelf && (changes.role ?? user.role) !== user.role) {
          throw new AppError('FORBIDDEN', 'You cannot change your own role.');
        }
        if (stopsBeingAdmin(user, changes)) await refuseLastAdmin(tx, user._id);
        // This is how the account of a farmer ends, and pictures of a farm can show people and their home.
        if (changes.active === false) await photos.removeAll(tx, user._id);
        // A switched-off account must not find its old sessions alive when it is switched on again.
        const endSessions = changes.active === false && { $inc: { sessionVersion: 1 } };
        return tx.users.update({ _id: user._id }, { $set: changes, ...endSessions });
      }),
  };
}
