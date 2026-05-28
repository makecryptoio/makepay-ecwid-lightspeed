const { randomUUID } = require('node:crypto');

function createStateStore() {
  const byId = new Map();
  const byPaymentLinkUid = new Map();

  return {
    create(summary) {
      const id = randomUUID();
      byId.set(id, {
        id,
        summary,
        paymentLinkUid: '',
        createdAt: new Date().toISOString(),
      });
      return id;
    },
    attachPaymentLink(id, uid) {
      const record = byId.get(id);
      if (!record) {
        return;
      }
      record.paymentLinkUid = uid;
      if (uid) {
        byPaymentLinkUid.set(uid, id);
      }
    },
    get(id) {
      return byId.get(id);
    },
    getByPaymentLinkUid(uid) {
      const id = byPaymentLinkUid.get(uid);
      return id ? byId.get(id) : undefined;
    },
    delete(id) {
      const record = byId.get(id);
      if (record && record.paymentLinkUid) {
        byPaymentLinkUid.delete(record.paymentLinkUid);
      }
      byId.delete(id);
    },
  };
}

module.exports = {
  createStateStore,
};

