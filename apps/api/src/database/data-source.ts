import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { ALL_V2_ENTITIES } from './entity-registry';
import { getDatabaseDataSourceOptions } from './database.config';
import { InitialSchemaV21731000000000 } from './migrations/1731000000000-InitialSchemaV2';
import { Phase2BusinessFlow1732000000000 } from './migrations/1732000000000-Phase2BusinessFlow';
import { Phase3ProductionReadiness1733000000000 } from './migrations/1733000000000-Phase3ProductionReadiness';
import { LegacyV2Bridge1734000000000 } from './migrations/1734000000000-LegacyV2Bridge';
import { TeacherPaymentsSchemaAlign1735000000000 } from './migrations/1735000000000-TeacherPaymentsSchemaAlign';
import { SchemaEntityAlign1736000000000 } from './migrations/1736000000000-SchemaEntityAlign';
import { CertificateUniquenessAlign1737000000000 } from './migrations/1737000000000-CertificateUniquenessAlign';
import { IntegrityHardening1738000000000 } from './migrations/1738000000000-IntegrityHardening';
import { TeacherDeletionSetNull1739000000000 } from './migrations/1739000000000-TeacherDeletionSetNull';
import { StudentDeletionSetNull1739100000000 } from './migrations/1739100000000-StudentDeletionSetNull';
import { LessonSeriesSlots1739200000000 } from './migrations/1739200000000-LessonSeriesSlots';
import { MaterialSoftDelete1739300000000 } from './migrations/1739300000000-MaterialSoftDelete';
import { MaterialInheritedGrants1739400000000 } from './migrations/1739400000000-MaterialInheritedGrants';
import { LessonConfirmationsTelegram1739500000000 } from './migrations/1739500000000-LessonConfirmationsTelegram';
import { LessonConfirmation3hRebuild1739600000000 } from './migrations/1739600000000-LessonConfirmation3hRebuild';
import { TelegramDeepLinkAnd24hReminder1739700000000 } from './migrations/1739700000000-TelegramDeepLinkAnd24hReminder';
import { PasswordResetTokens1739800000000 } from './migrations/1739800000000-PasswordResetTokens';
import { DropTelegramPendingInput1739900000000 } from './migrations/1739900000000-DropTelegramPendingInput';
import { TelegramNotifyPreferences1740000000000 } from './migrations/1740000000000-TelegramNotifyPreferences';
import { PendingRegistrationWantsStudent1740100000000 } from './migrations/1740100000000-PendingRegistrationWantsStudent';
import { MaterialCreatedByUser1740200000000 } from './migrations/1740200000000-MaterialCreatedByUser';
import { TeacherInviteLinks1740300000000 } from './migrations/1740300000000-TeacherInviteLinks';
import { CourseTemplateSortOrder1740400000000 } from './migrations/1740400000000-CourseTemplateSortOrder';
import { AssessmentSchema1740500000000 } from './migrations/1740500000000-AssessmentSchema';
import { CertificateAssessmentSource1740600000000 } from './migrations/1740600000000-CertificateAssessmentSource';
import { AssessmentAnswerReviewMeta1740700000000 } from './migrations/1740700000000-AssessmentAnswerReviewMeta';
import { PendingRegistrationInviteLinkId1740800000000 } from './migrations/1740800000000-PendingRegistrationInviteLinkId';
import { LessonRoomColumn1740900000000 } from './migrations/1740900000000-LessonRoomColumn';
import { RepairIndividualLessonAttendance1741000000000 } from './migrations/1741000000000-RepairIndividualLessonAttendance';
import { RepairCompletedIndividualAttendance1741100000000 } from './migrations/1741100000000-RepairCompletedIndividualAttendance';
import { RepairLessonAttendanceData1741200000000 } from './migrations/1741200000000-RepairLessonAttendanceData';
import { RepairStudentUserNameSync1741300000000 } from './migrations/1741300000000-RepairStudentUserNameSync';
import { RepairAttendanceDuplicatesAndConstraints1741400000000 } from './migrations/1741400000000-RepairAttendanceDuplicatesAndConstraints';
import { TeacherMonthlyPayouts1741500000000 } from './migrations/1741500000000-TeacherMonthlyPayouts';
import { RepairOrphanTeacherRelations1741600000000 } from './migrations/1741600000000-RepairOrphanTeacherRelations';
import { TutorFoundation1741700000000 } from './migrations/1741700000000-TutorFoundation';
import { TutorStudentsAndInvites1741800000000 } from './migrations/1741800000000-TutorStudentsAndInvites';
import { HomeworkSchema1741900000000 } from './migrations/1741900000000-HomeworkSchema';
import { LessonVideoFields1742000000000 } from './migrations/1742000000000-LessonVideoFields';
import { StudentPendingAssignmentStatus1742100000000 } from './migrations/1742100000000-StudentPendingAssignmentStatus';
import { TutorProfileAndSettings1742200000000 } from './migrations/1742200000000-TutorProfileAndSettings';
import { TeacherStudentContacts1742300000000 } from './migrations/1742300000000-TeacherStudentContacts';
import { TeacherStudentContactBalance1742400000000 } from './migrations/1742400000000-TeacherStudentContactBalance';
import { TutorMaterialAccess1742500000000 } from './migrations/1742500000000-TutorMaterialAccess';
import { TutorHomeworkOwnership1742600000000 } from './migrations/1742600000000-TutorHomeworkOwnership';
import { HomeworkLocalResultAsAssignmentResult1742700000000 } from './migrations/1742700000000-HomeworkLocalResultAsAssignmentResult';
import { ExamBlocksAndChangeJournal1742800000000 } from './migrations/1742800000000-ExamBlocksAndChangeJournal';
import { DropAssessmentBlueprintTemplate1742900000000 } from './migrations/1742900000000-DropAssessmentBlueprintTemplate';
import { DropAssessmentBanks1743000000000 } from './migrations/1743000000000-DropAssessmentBanks';
import { HomeworkInlineQuestions1743100000000 } from './migrations/1743100000000-HomeworkInlineQuestions';
import { LessonStudentChangeHistory1743200000000 } from './migrations/1743200000000-LessonStudentChangeHistory';
import { CleanupInactiveStaffAsStudents1743300000000 } from './migrations/1743300000000-CleanupInactiveStaffAsStudents';
import { UserAvatarFields1743400000000 } from './migrations/1743400000000-UserAvatarFields';
import { ContentTasksExamPartsHomeworkTasks1743500000000 } from './migrations/1743500000000-ContentTasksExamPartsHomeworkTasks';
import { ChatsModule1743600000000 } from './migrations/1743600000000-ChatsModule';
import { SplitReadingListeningTasks1743800000000 } from './migrations/1743800000000-SplitReadingListeningTasks';
import { ChatPrivacyAndDmRequests1743900000000 } from './migrations/1743900000000-ChatPrivacyAndDmRequests';
import { DropAssessmentContentTasks1744000000000 } from './migrations/1744000000000-DropAssessmentContentTasks';
import { ChatLessonId1744100000000 } from './migrations/1744100000000-ChatLessonId';
import { UserCryptoAndDmE2ee1744200000000 } from './migrations/1744200000000-UserCryptoAndDmE2ee';
import { DropLonghuaAiTables1744300000000 } from './migrations/1744300000000-DropLonghuaAiTables';
import { ManualQuestionAudioAndReview1744400000000 } from './migrations/1744400000000-ManualQuestionAudioAndReview';
import { SubjectSystemChats1744500000000 } from './migrations/1744500000000-SubjectSystemChats';
import { ReadingListeningTaskVocabulary1744600000000 } from './migrations/1744600000000-ReadingListeningTaskVocabulary';
import { ChatMemberLastReadAtAndUnreadRepair1744700000000 } from './migrations/1744700000000-ChatMemberLastReadAtAndUnreadRepair';
import { ChatUnreadTimestampPrecisionRepair1744800000000 } from './migrations/1744800000000-ChatUnreadTimestampPrecisionRepair';
import { HomeworkAssignmentLifecycle1744900000000 } from './migrations/1744900000000-HomeworkAssignmentLifecycle';
import { MaterialsListPerformanceIndexes1745000000000 } from './migrations/1745000000000-MaterialsListPerformanceIndexes';
import { OneActiveInviteLinkPerOwner1745100000000 } from './migrations/1745100000000-OneActiveInviteLinkPerOwner';
import { LessonChatKindAndBackfill1745200000000 } from './migrations/1745200000000-LessonChatKindAndBackfill';
import { ExamAcademySchema1745300000000 } from './migrations/1745300000000-ExamAcademySchema';
import { ExamContentPlatformSchema1745400000000 } from './migrations/1745400000000-ExamContentPlatformSchema';
import { AssessmentQuestionBankScope1745500000000 } from './migrations/1745500000000-AssessmentQuestionBankScope';
import { DropExamContentInReview1745600000000 } from './migrations/1745600000000-DropExamContentInReview';
import { LessonRecurrenceSeries1745700000000 } from './migrations/1745700000000-LessonRecurrenceSeries';
import { TeacherContactBalanceStudentSsot1745800000000 } from './migrations/1745800000000-TeacherContactBalanceStudentSsot';
import { DropContactLessonBalanceTutorTable1745900000000 } from './migrations/1745900000000-DropContactLessonBalanceTutorTable';
import { InstructorScheduleDigests1746000000000 } from './migrations/1746000000000-InstructorScheduleDigests';
import { MaterialFileMetadata1746100000000 } from './migrations/1746100000000-MaterialFileMetadata';
import { LessonRecurrenceExceptions1746200000000 } from './migrations/1746200000000-LessonRecurrenceExceptions';
import { WebPushAndNotificationEvents1746300000000 } from './migrations/1746300000000-WebPushAndNotificationEvents';
import { ChatMemberListPrefs1746400000000 } from './migrations/1746400000000-ChatMemberListPrefs';
import { HomeworkGradingMode1746500000000 } from './migrations/1746500000000-HomeworkGradingMode';
import { AssessmentExamDescription1746600000000 } from './migrations/1746600000000-AssessmentExamDescription';
import { HomeworkAccess1746700000000 } from './migrations/1746700000000-HomeworkAccess';
import { B2bSalesFoundation1746800000000 } from './migrations/1746800000000-B2bSalesFoundation';
import { UserDeletionFkAlign1746900000000 } from './migrations/1746900000000-UserDeletionFkAlign';
import { SalesDiaryFoundation1747000000000 } from './migrations/1747000000000-SalesDiaryFoundation';
import { StudentMergeFoundation1747100000000 } from './migrations/1747100000000-StudentMergeFoundation';
import { StudentLessonBalanceAdjustments1747200000000 } from './migrations/1747200000000-StudentLessonBalanceAdjustments';
import { StudentBalanceLedger1747300000000 } from './migrations/1747300000000-StudentBalanceLedger';
import { AssessmentResultFinalScore1747400000000 } from './migrations/1747400000000-AssessmentResultFinalScore';
import { StudentIsArchived1747500000000 } from './migrations/1747500000000-StudentIsArchived';
import { AssessmentExamPartDescription1747600000000 } from './migrations/1747600000000-AssessmentExamPartDescription';
import { AssignmentExtraAttempts1747700000000 } from './migrations/1747700000000-AssignmentExtraAttempts';
import { AssignmentLearnerAttemptQuotas1747800000000 } from './migrations/1747800000000-AssignmentLearnerAttemptQuotas';
import { AuditSecurityPerfIndexes1747900000000 } from './migrations/1747900000000-AuditSecurityPerfIndexes';
import { ReceptionTelegramFoundation1748000000000 } from './migrations/1748000000000-ReceptionTelegramFoundation';
import { LonghuaJourneyFoundation1748200000000 } from './migrations/1748200000000-LonghuaJourneyFoundation';
import { LonghuaJourneyTeacherLifetime1748300000000 } from './migrations/1748300000000-LonghuaJourneyTeacherLifetime';
import { MaterialAccessScopes1748400000000 } from './migrations/1748400000000-MaterialAccessScopes';
import { JourneyWowExpansion1748500000000 } from './migrations/1748500000000-JourneyWowExpansion';

export default new DataSource({
  ...getDatabaseDataSourceOptions(),
  entities: ALL_V2_ENTITIES,
  migrations: [
    InitialSchemaV21731000000000,
    Phase2BusinessFlow1732000000000,
    Phase3ProductionReadiness1733000000000,
    LegacyV2Bridge1734000000000,
    TeacherPaymentsSchemaAlign1735000000000,
    SchemaEntityAlign1736000000000,
    CertificateUniquenessAlign1737000000000,
    IntegrityHardening1738000000000,
    TeacherDeletionSetNull1739000000000,
    StudentDeletionSetNull1739100000000,
    LessonSeriesSlots1739200000000,
    MaterialSoftDelete1739300000000,
    MaterialInheritedGrants1739400000000,
    LessonConfirmationsTelegram1739500000000,
    LessonConfirmation3hRebuild1739600000000,
    TelegramDeepLinkAnd24hReminder1739700000000,
    PasswordResetTokens1739800000000,
    DropTelegramPendingInput1739900000000,
    TelegramNotifyPreferences1740000000000,
    PendingRegistrationWantsStudent1740100000000,
    MaterialCreatedByUser1740200000000,
    TeacherInviteLinks1740300000000,
    CourseTemplateSortOrder1740400000000,
    AssessmentSchema1740500000000,
    CertificateAssessmentSource1740600000000,
    AssessmentAnswerReviewMeta1740700000000,
    PendingRegistrationInviteLinkId1740800000000,
    LessonRoomColumn1740900000000,
    RepairIndividualLessonAttendance1741000000000,
    RepairCompletedIndividualAttendance1741100000000,
    RepairLessonAttendanceData1741200000000,
    RepairStudentUserNameSync1741300000000,
    RepairAttendanceDuplicatesAndConstraints1741400000000,
    TeacherMonthlyPayouts1741500000000,
    RepairOrphanTeacherRelations1741600000000,
    TutorFoundation1741700000000,
    TutorStudentsAndInvites1741800000000,
    HomeworkSchema1741900000000,
    LessonVideoFields1742000000000,
    StudentPendingAssignmentStatus1742100000000,
    TutorProfileAndSettings1742200000000,
    TeacherStudentContacts1742300000000,
    TeacherStudentContactBalance1742400000000,
    TutorMaterialAccess1742500000000,
    TutorHomeworkOwnership1742600000000,
    HomeworkLocalResultAsAssignmentResult1742700000000,
    ExamBlocksAndChangeJournal1742800000000,
    DropAssessmentBlueprintTemplate1742900000000,
    DropAssessmentBanks1743000000000,
    HomeworkInlineQuestions1743100000000,
    LessonStudentChangeHistory1743200000000,
    CleanupInactiveStaffAsStudents1743300000000,
    UserAvatarFields1743400000000,
    ContentTasksExamPartsHomeworkTasks1743500000000,
    ChatsModule1743600000000,
    SplitReadingListeningTasks1743800000000,
    ChatPrivacyAndDmRequests1743900000000,
    DropAssessmentContentTasks1744000000000,
    ChatLessonId1744100000000,
    UserCryptoAndDmE2ee1744200000000,
    DropLonghuaAiTables1744300000000,
    ManualQuestionAudioAndReview1744400000000,
    SubjectSystemChats1744500000000,
    ReadingListeningTaskVocabulary1744600000000,
    ChatMemberLastReadAtAndUnreadRepair1744700000000,
    ChatUnreadTimestampPrecisionRepair1744800000000,
    HomeworkAssignmentLifecycle1744900000000,
    MaterialsListPerformanceIndexes1745000000000,
    OneActiveInviteLinkPerOwner1745100000000,
    LessonChatKindAndBackfill1745200000000,
    ExamAcademySchema1745300000000,
    ExamContentPlatformSchema1745400000000,
    AssessmentQuestionBankScope1745500000000,
    DropExamContentInReview1745600000000,
    LessonRecurrenceSeries1745700000000,
    TeacherContactBalanceStudentSsot1745800000000,
    DropContactLessonBalanceTutorTable1745900000000,
    InstructorScheduleDigests1746000000000,
    MaterialFileMetadata1746100000000,
    LessonRecurrenceExceptions1746200000000,
    WebPushAndNotificationEvents1746300000000,
    ChatMemberListPrefs1746400000000,
    HomeworkGradingMode1746500000000,
    AssessmentExamDescription1746600000000,
    HomeworkAccess1746700000000,
    B2bSalesFoundation1746800000000,
    UserDeletionFkAlign1746900000000,
    SalesDiaryFoundation1747000000000,
    StudentMergeFoundation1747100000000,
    StudentLessonBalanceAdjustments1747200000000,
    StudentBalanceLedger1747300000000,
    AssessmentResultFinalScore1747400000000,
    StudentIsArchived1747500000000,
    AssessmentExamPartDescription1747600000000,
    AssignmentExtraAttempts1747700000000,
    AssignmentLearnerAttemptQuotas1747800000000,
    AuditSecurityPerfIndexes1747900000000,
    ReceptionTelegramFoundation1748000000000,
    LonghuaJourneyFoundation1748200000000,
    LonghuaJourneyTeacherLifetime1748300000000,
    MaterialAccessScopes1748400000000,
    JourneyWowExpansion1748500000000,
  ],
  synchronize: false,
});
