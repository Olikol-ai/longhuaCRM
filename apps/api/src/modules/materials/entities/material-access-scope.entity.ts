import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { UserEntity } from '../../users/entities/user.entity';
import { GrantedByRole } from './material-access.entity';

/** User-level material access scope (not bound to a single material_id). */
export type MaterialAccessScopeKind = 'all';

@Entity('material_access_scopes')
@Unique('UQ_material_access_scopes_user', ['userId'])
export class MaterialAccessScopeEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('IDX_material_access_scopes_user')
  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  @ManyToOne(() => UserEntity, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: UserEntity;

  /** Currently only `all` — grants every active material, including future ones. */
  @Column({ name: 'scope', type: 'varchar', length: 16 })
  scope!: MaterialAccessScopeKind;

  @Column({
    name: 'granted_by_role',
    type: 'varchar',
    length: 16,
  })
  grantedByRole!: GrantedByRole;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
