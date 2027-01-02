import { AppError, conflict, invalidField, notFound } from '../errors.js';
import {
  DOCUMENT_PICTURE,
  LONGEST_VALID_DAYS,
  documentsFor,
  problemsWith,
  warnUntil,
} from '../rules/applications.js';
import { addDays, dayOf } from '../rules/days.js';
import { isDuplicate } from '../store/types.js';
import { contains, findPage } from './lists.js';
import { locate } from './locate.js';
import { OPENING } from './openings.js';
import { newPhotoId } from './photo-rows.js';
import { plainBytes } from './photos.js';

const FIELDS = Object.freeze({ name: 'town', postalCode: 'postalCode', pin: 'pin' });
const CHANGED = 'This application changed a moment ago. Load it again.';

/** How people join: they say who they are, add their papers, and an admin of Freshbee decides. */
export function createApplicationService({ store, pictures, safe, notices, clock }) {
  const today = () => dayOf(clock());
  const runningOut = () => ({
    status: 'approved',
    documents: { $elemMatch: { expires: { $ne: null, $lte: warnUntil(today()) } } },
  });

  async function getOwn(source, { _id }) {
    const application = await source.applications.findOne({ _id });
    if (!application) throw notFound('The application');
    return application;
  }

  /** With what is asked for and what is still wrong, so a screen never works that out by itself. */
  function describe(application) {
    const wanted = documentsFor(application.role, application.details);
    return { ...application, wanted, problems: problemsWith(wanted, application.documents, today()) };
  }

  /**
   * A change by the owner. Two at once write the same account, so they clash and the second one looks again.
   * Before the approval nothing moves while an admin reads it. After it, every new paper goes to an admin at once.
   */
  const change = (user, work) =>
    store.transaction(async (tx) => {
      const now = await tx.users.update({ _id: user._id, active: true }, { $inc: { turns: 1 } });
      if (!now) throw new AppError('NOT_SIGNED_IN', 'Please sign in first.');
      const application = await getOwn(tx, user);
      if (!now.approved && application.status === 'sent') {
        throw conflict('We are reading your application. Take it back first to change something.');
      }
      const changes = await work(tx, application, now);
      const again = now.approved && {
        status: 'sent',
        sentAt: clock(),
        version: application.version + 1,
        message: '',
      };
      const saved = await tx.applications.update({ _id: user._id }, { $set: { ...changes, ...again } });
      if (saved.status === 'sent') await notices.tellAdmins(tx, 'application-sent', saved);
      return saved;
    });

  function checkDay(expires) {
    if (expires < today()) throw invalidField('expires', 'This day is over. Send one that is valid');
    if (expires > addDays(today(), LONGEST_VALID_DAYS)) {
      throw invalidField('expires', 'This is too far away. Check the year');
    }
  }

  function checkWanted({ role, details }, kind) {
    if (!details) throw conflict('Fill in your details first. They decide which documents we need.');
    if (!documentsFor(role, details).some((wanted) => wanted.kind === kind)) {
      throw invalidField('kind', 'We do not need this from you');
    }
  }

  async function dropFiles(tx, documents) {
    for (const { id } of documents) await tx.applicationFiles.remove({ _id: id });
  }

  const refuseTaken = async (role, { name }) => {
    if (role !== 'store' || !(await store.warehouses.findOne({ name }))) return;
    throw invalidField('name', 'There is already a store with this name');
  };

  /** For an admin: the application, and the account behind it. */
  async function withPeople(applications) {
    const users = await store.users.find({ _id: { $in: applications.map(({ _id }) => _id) } });
    const byId = new Map(users.map((user) => [String(user._id), user]));
    return applications.map((one) => ({ ...describe(one), user: byId.get(String(one._id)) }));
  }

  /** Only the version that the admin read, and only while it waits. */
  const decide = (id, version, work) =>
    store.transaction(async (tx) => {
      const application = await tx.applications.findOne({ _id: id });
      if (!application) throw notFound('The application');
      if (application.status !== 'sent' || application.version !== version) throw conflict(CHANGED);
      const changes = await work(tx, application);
      const decided = { ...changes, decidedAt: clock() };
      await notices.tell(tx, [id], `application-${changes.status}`, application);
      return tx.applications.update({ _id: id }, { $set: decided });
    });

  const readFile = async (application, id) => {
    const file = application && (await store.applicationFiles.findOne({ _id: id }));
    if (!file) throw notFound('The document');
    return safe.open(plainBytes(file.bytes), id);
  };

  return {
    /** Part of signing up. */
    start: (tx, { _id, role }) =>
      tx.applications.insert({ _id, role, status: 'draft', version: 0, documents: [], createdAt: clock() }),

    getOwn: async (user) => describe(await getOwn(store, user)),

    async saveDetails(user, role, { town, postalCode, pin, ...input }) {
      if (user.role !== role) throw new AppError('FORBIDDEN', 'This form is for somebody else.');
      const { name, lat, lng } = locate({ name: town, postalCode, pin }, FIELDS);
      const details = { ...input, town: name, postalCode, lat, lng };
      const saved = await change(user, async (_tx, _application, { approved }) => {
        if (approved) throw conflict('We have checked these details. Call us to change them.');
        return { details };
      });
      return describe(saved);
    },

    /** One picture for each kind. A new one takes the place of the old one. */
    async addDocument(user, { kind, expires = null }, sent) {
      if (expires) checkDay(expires);
      checkWanted(await getOwn(store, user), kind);
      const { bytes } = await pictures.clean(sent, DOCUMENT_PICTURE);
      const id = newPhotoId();
      const saved = await change(user, async (tx, application) => {
        checkWanted(application, kind);
        const old = application.documents.filter((document) => document.kind === kind);
        const others = application.documents.filter((document) => document.kind !== kind);
        await dropFiles(tx, old);
        await tx.applicationFiles.insert({ _id: id, bytes: safe.lock(bytes, id) });
        const day = expires ?? (user.approved ? null : (old[0]?.expires ?? null));
        return { documents: [...others, { id, kind, expires: day, addedAt: clock() }] };
      });
      return describe(saved);
    },

    async setExpiry(user, id, expires) {
      checkDay(expires);
      const saved = await change(user, async (_tx, { documents }) => {
        if (!documents.some((document) => document.id === id)) throw notFound('The document');
        return { documents: documents.map((one) => (one.id === id ? { ...one, expires } : one)) };
      });
      return describe(saved);
    },

    async removeDocument(user, id) {
      const saved = await change(user, async (tx, { documents }, { approved }) => {
        const own = documents.filter((document) => document.id === id);
        if (own.length === 0) throw notFound('The document');
        if (approved) throw conflict('We need this document. Send a newer one instead.');
        await dropFiles(tx, own);
        return { documents: documents.filter((document) => document.id !== id) };
      });
      return describe(saved);
    },

    /** Papers that are no longer asked for go now, so an admin never gets to see them. */
    async send(user) {
      const { details, role } = await getOwn(store, user);
      if (!details) throw conflict('Fill in your details first.');
      if (!user.approved) await refuseTaken(role, details);
      const saved = await change(user, async (tx, application, { approved }) => {
        if (approved) throw conflict('Your account is open already.');
        const { wanted, problems } = describe(application);
        if (Object.keys(problems).length > 0) {
          const fields = Object.entries(problems).map(([kind, why]) => [`documents.${kind}`, why]);
          throw new AppError('VALIDATION', 'Something is still missing.', {
            fields: Object.fromEntries(fields),
          });
        }
        const isWanted = ({ kind }) => wanted.some((one) => one.kind === kind);
        await dropFiles(
          tx,
          application.documents.filter((document) => !isWanted(document)),
        );
        return {
          documents: application.documents.filter(isWanted),
          status: 'sent',
          version: application.version + 1,
          sentAt: clock(),
          message: '',
        };
      });
      return describe(saved);
    },

    /** Somebody saw a mistake after sending. Of this and an approval at the same moment, only one works. */
    async takeBack(user) {
      const saved = await store.transaction(async (tx) => {
        const now = await tx.users.findOne({ _id: user._id });
        if (now.approved) throw conflict('Your account is open already.');
        return tx.applications.update({ _id: user._id, status: 'sent' }, { $set: { status: 'draft' } });
      });
      if (!saved) throw conflict(CHANGED);
      return describe(saved);
    },

    /** Part of closing an account: the papers go with it. */
    async removeAll(tx, userId) {
      const application = await tx.applications.remove({ _id: userId });
      if (application) await dropFiles(tx, application.documents);
    },

    async readOwnFile(user, id) {
      return readFile(await store.applications.findOne({ _id: user._id, 'documents.id': id }), id);
    },

    readAnyFile: async (id) => readFile(await store.applications.findOne({ 'documents.id': id }), id),

    /** Who waits longest comes first. */
    async list({ q, status, role, expiring, ...paging }) {
      const text = q && contains(q);
      const named = text && (await store.users.find({ $or: [{ name: text }, { email: text }] }));
      const filter = {
        ...(named && { $or: [{ 'details.name': text }, { _id: { $in: named.map(({ _id }) => _id) } }] }),
        ...(role && { role }),
        ...(status && { status }),
        ...(expiring && runningOut()),
      };
      const found = await findPage(store.applications, filter, { ...paging, sort: { sentAt: 1 } });
      return { ...found, rows: await withPeople(found.rows) };
    },

    async get(id) {
      const application = await store.applications.findOne({ _id: id });
      if (!application) throw notFound('The application');
      return (await withPeople([application]))[0];
    },

    async approve(admin, id, version) {
      const decided = await decide(id, version, async (tx, application) => {
        if (Object.keys(describe(application).problems).length > 0) {
          throw conflict('A document is missing or no longer valid. Send the application back.');
        }
        const user = await tx.users.findOne({ _id: id, active: true, role: application.role });
        if (!user) throw conflict('This account is switched off, or has another role now.');
        if (!user.approved) {
          const { details, role } = application;
          const opened = await OPENING[role](tx, user, details).catch((error) => {
            if (!isDuplicate(error)) throw error;
            throw conflict('There is already a store with this name, or a vehicle with this plate.');
          });
          const account = { ...opened, approved: true, phone: details.phone };
          await tx.users.update({ _id: user._id }, { $set: account });
        }
        return { status: 'approved', message: '', decidedBy: { id: admin._id, name: admin.name } };
      });
      return (await withPeople([decided]))[0];
    },

    async giveBack(admin, id, { version, reason }) {
      const decided = await decide(id, version, async () => {
        return { status: 'returned', message: reason, decidedBy: { id: admin._id, name: admin.name } };
      });
      return (await withPeople([decided]))[0];
    },

    /** How many wait, and how many papers run out soon. */
    async count() {
      const [waiting, expiring] = await Promise.all([
        store.applications.count({ status: 'sent' }),
        store.applications.count(runningOut()),
      ]);
      return { waiting, expiring };
    },
  };
}
