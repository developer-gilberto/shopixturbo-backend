import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger } from '@nestjs/common';
import { Job } from 'bullmq';
import { constants } from 'src/configs/constants.config';
import { MailService } from './mail.service';

@Processor(constants.MAIL_QUEUE)
export class MailProcessor extends WorkerHost {
  private readonly logger = new Logger(MailProcessor.name);

  constructor(private readonly mailService: MailService) {
    super();
  }

  async process(job: Job): Promise<void> {
    switch (job.name) {
      case constants.SEND_VERIFICATION_EMAIL_JOB:
        await this.handleSendVerificationEmail(job);
        break;
      case constants.SEND_PASSWORD_RESET_EMAIL_JOB:
        await this.handleSendPasswordResetEmail(job);
        break;
      default:
        this.logger.warn(`Job desconhecido recebido: ${job.name}`);
    }
  }

  private async handleSendVerificationEmail(job: Job): Promise<void> {
    const { to, token } = job.data;
    this.logger.log(`Processando envio de email para "${to}" (${job.attemptsMade + 1}° tentativa)`);
    await this.mailService.sendVerificationEmail(to, token);
  }

  private async handleSendPasswordResetEmail(job: Job): Promise<void> {
    const { to, token } = job.data;
    this.logger.log(`Processando envio de email de redefinição para "${to}" (${job.attemptsMade + 1}° tentativa)`);
    await this.mailService.sendPasswordResetEmail(to, token);
  }
}
