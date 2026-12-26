#!/usr/bin/env -S node
import type { Contract as Start } from '../../snapshots/776cbca447cd5d2e9437bb9489436cd2d0b06d5b9fed618b41758286edf52231/contract';
import startContract from '../../snapshots/776cbca447cd5d2e9437bb9489436cd2d0b06d5b9fed618b41758286edf52231/contract.json' with { type: 'json' };
import type { Contract as End } from '../../snapshots/dbcc50a612fbc7b829ed269d520ec84501418ffdcaed600332ad0d56bd994eed/contract';
import endContract from '../../snapshots/dbcc50a612fbc7b829ed269d520ec84501418ffdcaed600332ad0d56bd994eed/contract.json' with { type: 'json' };
import { Migration, MigrationCLI, col, fn, primaryKey, sql } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.createTable({
        schema: 'public',
        table: 'DemoPaymentAttempt',
        columns: [
          col('createdAt', 'timestamptz(3)', {
            notNull: true,
            default: fn(sql`now()`),
            codecRef: { codecId: 'pg/timestamptz-date@1', typeParams: { precision: 3 } },
          }),
          col('demoStatus', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('id', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('idempotencyKeyHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('orderId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
          col('payloadHash', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('paymentMethod', 'text', { notNull: true, codecRef: { codecId: 'pg/text@1' } }),
          col('transactionReference', 'text', {
            notNull: true,
            codecRef: { codecId: 'pg/text@1' },
          }),
          col('workspaceId', 'uuid', { notNull: true, codecRef: { codecId: 'pg/uuid@1' } }),
        ],
        constraints: [primaryKey(['id'])],
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('demoPaymentReference', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addColumn({
        schema: 'public',
        table: 'Order',
        column: col('paymentMethod', 'text', { codecRef: { codecId: 'pg/text@1' } }),
      }),
      this.addUnique({
        schema: 'public',
        table: 'DemoPaymentAttempt',
        constraint: 'DemoPaymentAttempt_workspaceId_idempotencyKeyHash_key',
        columns: ['workspaceId', 'idempotencyKeyHash'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'DemoPaymentAttempt',
        index: 'DemoPaymentAttempt_orderId_createdAt_idx_cf5e070a',
        columns: ['orderId', 'createdAt'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'DemoPaymentAttempt',
        index: 'DemoPaymentAttempt_orderId_idx_d284871b',
        columns: ['orderId'],
      }),
      this.createIndex({
        schema: 'public',
        table: 'DemoPaymentAttempt',
        index: 'DemoPaymentAttempt_workspaceId_idx_ba65f874',
        columns: ['workspaceId'],
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'DemoPaymentAttempt',
        foreignKey: {
          name: 'DemoPaymentAttempt_orderId_fkey',
          columns: ['orderId'],
          references: { schema: 'public', table: 'Order', columns: ['id'] },
          onDelete: 'cascade',
        },
      }),
      this.addForeignKey({
        schema: 'public',
        table: 'DemoPaymentAttempt',
        foreignKey: {
          name: 'DemoPaymentAttempt_workspaceId_fkey',
          columns: ['workspaceId'],
          references: { schema: 'public', table: 'Workspace', columns: ['id'] },
        },
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
