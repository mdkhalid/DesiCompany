import { Column, Entity, OneToMany } from 'typeorm';
import { BaseEntity } from '../../common/entities/base.entity';
import { Booking } from '../../bookings/entities/booking.entity';

@Entity('cities')
export class City extends BaseEntity {
  @Column({ unique: true })
  nameEn: string;

  @Column()
  nameHi: string;

  @Column({ nullable: true })
  state: string;

  @Column({ default: true })
  isActive: boolean;

  @Column({ default: 0 })
  sortOrder: number;

  @OneToMany('User', 'city' as never)
  users?: never[];

  @OneToMany('Provider', 'city' as never)
  providers?: never[];

  @OneToMany('JobRequest', 'city' as never)
  jobRequests?: never[];

  @OneToMany(() => Booking, (booking) => booking.city)
  bookings?: Booking[];
}
