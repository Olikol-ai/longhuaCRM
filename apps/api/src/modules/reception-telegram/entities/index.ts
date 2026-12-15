import { ReceptionAdminMessageRefEntity } from './reception-admin-message-ref.entity';
import { ReceptionAdminSessionEntity } from './reception-admin-session.entity';
import { ReceptionClientSessionEntity } from './reception-client-session.entity';
import { ReceptionDialogEntity } from './reception-dialog.entity';
import { ReceptionInquiryEntity } from './reception-inquiry.entity';
import { ReceptionMessageEntity } from './reception-message.entity';

export {
  ReceptionInquiryEntity,
  ReceptionDialogEntity,
  ReceptionMessageEntity,
  ReceptionClientSessionEntity,
  ReceptionAdminSessionEntity,
  ReceptionAdminMessageRefEntity,
};

export const RECEPTION_TELEGRAM_ENTITIES = [
  ReceptionInquiryEntity,
  ReceptionDialogEntity,
  ReceptionMessageEntity,
  ReceptionClientSessionEntity,
  ReceptionAdminSessionEntity,
  ReceptionAdminMessageRefEntity,
];
