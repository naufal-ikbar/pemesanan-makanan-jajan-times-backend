/**
 * @type {import('node-pg-migrate').ColumnDefinitions | undefined}
 */
export const shorthands = undefined;

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const up = (pgm) => {
  pgm.createTable('orders', {
    id: 'id',
    order_number: {
      type: 'varchar(30)',
      notNull: true,
      unique: true,
    },
    handled_by: {
      type: 'integer',
      references: 'users(id)',
      onDelete: 'SET NULL',
    },
    customer_name: {
      type: 'varchar(150)',
      notNull: true,
    },
    customer_phone: {
      type: 'varchar(20)',
      notNull: true,
    },
    customer_note: {
      type: 'text',
    },
    total_amount: {
      type: 'numeric(12,2)',
      notNull: true,
      default: 0,
      check: 'total_amount >= 0',
    },
    status: {
      type: 'varchar(20)',
      notNull: true,
      default: 'pending',
      check:
        "status IN ('pending', 'confirmed', 'processing', 'ready', 'completed', 'cancelled')",
    },
    payment_status: {
      type: 'varchar(20)',
      notNull: true,
      default: 'unpaid',
      check:
        "payment_status IN ('unpaid', 'pending', 'paid', 'failed', 'refunded')",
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
    completed_at: {
      type: 'timestamp',
    },
  });

  pgm.createIndex('orders', 'status', {
    name: 'idx_orders_status',
  });

  pgm.createIndex('orders', 'created_at', {
    name: 'idx_orders_created_at',
  });
};

/**
 * @param pgm {import('node-pg-migrate').MigrationBuilder}
 * @param run {() => void | undefined}
 * @returns {Promise<void> | void}
 */
export const down = (pgm) => {
  pgm.dropTable('orders');
};
