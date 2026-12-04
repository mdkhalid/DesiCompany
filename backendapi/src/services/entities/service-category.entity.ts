import { Column, Entity, ManyToOne, OneToMany, JoinColumn } from 'typeorm';
import { BaseEntity } from '../../common/entities/base.entity';
import { CommissionType } from '../../common/enums/commission-type.enum';
import { PricingModel } from '../../common/enums/pricing-model.enum';
import { ProviderService } from './provider-service.entity';

@Entity('service_categories')
export class ServiceCategory extends BaseEntity {
  @Column({ unique: true })
  nameEn: string;

  @Column()
  nameHi: string;

  @Column({ nullable: true })
  icon: string;

  @Column({
    type: 'enum',
    enum: CommissionType,
    default: CommissionType.PERCENTAGE,
  })
  commissionType: CommissionType;

  @Column({ type: 'decimal', precision: 10, scale: 2, default: 10 })
  commissionValue: number;

  @Column({ default: true })
  isActive: boolean;

  @Column({
    type: 'simple-array',
    default: `${PricingModel.FIXED},${PricingModel.HOURLY},${PricingModel.DAILY}`,
  })
  pricingModels: PricingModel[];

  @Column({ type: 'varchar', nullable: true })
  defaultPricingModel?: PricingModel;

  @ManyToOne(() => ServiceCategory, (category) => category.children, {
    nullable: true,
    onDelete: 'SET NULL',
  })
  @JoinColumn({ name: 'parent_id' })
  parent?: ServiceCategory;

  @OneToMany(() => ServiceCategory, (category) => category.parent)
  children?: ServiceCategory[];

  @OneToMany(
    () => ProviderService,
    (providerService) => providerService.category,
  )
  providerServices?: ProviderService[];
}
