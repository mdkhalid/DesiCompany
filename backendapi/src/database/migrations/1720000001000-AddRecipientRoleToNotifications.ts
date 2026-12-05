import {
  MigrationInterface,
  QueryRunner,
  TableColumn,
  TableIndex,
} from 'typeorm';

export class AddRecipientRoleToNotifications1720000001000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // The baseline migration (1700000000000-InitialSchema) already creates this
    // column and index from the entity metadata. Skip when they are present so
    // the chain also works on a database built by the baseline.
    const table = await queryRunner.getTable('notifications');
    if (table && !table.findColumnByName('recipient_role')) {
      await queryRunner.addColumn(
        'notifications',
        new TableColumn({
          name: 'recipient_role',
          type: 'enum',
          enumName: 'notifications_recipient_role_enum',
          enum: ['customer', 'provider', 'admin'],
          isNullable: true,
        }),
      );
    }

    if (
      table &&
      !table.indices.some(
        (idx) => idx.name === 'IDX_notifications_user_recipient_role',
      )
    ) {
      await queryRunner.createIndex(
        'notifications',
        new TableIndex({
          name: 'IDX_notifications_user_recipient_role',
          columnNames: ['user_id', 'recipient_role'],
        }),
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropIndex(
      'notifications',
      'IDX_notifications_user_recipient_role',
    );
    await queryRunner.dropColumn('notifications', 'recipient_role');
    await queryRunner.query(
      'DROP TYPE IF EXISTS notifications_recipient_role_enum',
    );
  }
}
