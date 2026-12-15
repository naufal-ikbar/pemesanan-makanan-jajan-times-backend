/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 */
export const up = (pgm) => {
  pgm.createTable('payments', {
    id: 'id',
    order_id: {
      type: 'integer',
      notNull: true,
      unique: true,
      references: 'orders(id)',
      onDelete: 'CASCADE',
    },
    provider: {
      type: 'varchar(20)',
      notNull: true,
      check: "provider IN ('midtrans', 'manual')",
    },
    provider_order_id: {
      type: 'varchar(30)',
      unique: true,
    },
    provider_transaction_id: {
      type: 'varchar(100)',
    },
    payment_type: {
      type: 'varchar(50)',
    },
    status: {
      type: 'varchar(20)',
      notNull: true,
      check: "status IN ('unpaid', 'pending', 'paid', 'failed', 'refunded')",
    },
    amount: {
      type: 'numeric(12,2)',
      notNull: true,
      check: 'amount >= 0',
    },
    redirect_url: {
      type: 'text',
    },
    created_at: {
      type: 'timestamp',
      notNull: true,
      default: pgm.func('CURRENT_TIMESTAMP'),
    },
    updated_at: {
      type: 'timestamp',
      notNull: true,
      default: pgm.func('CURRENT_TIMESTAMP'),
    },
  });
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 */
export const down = (pgm) => {
  pgm.dropTable('payments');
};
