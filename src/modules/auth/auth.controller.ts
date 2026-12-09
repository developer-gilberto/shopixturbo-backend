import { Body, Controller, Get, HttpStatus, Post, Query, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiResponse } from '@nestjs/swagger';
import type { Response } from 'express';
import { CurrentUser } from 'src/common/decorators/current-user.decorator';
import type { TokenPayload } from 'src/common/types/token-payload.type';
import { Env } from 'src/configs/env.schema';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { UserResponseDTO } from '../users/users.dto';
import {
  EmailDTO,
  ForgotPasswordDTO,
  ForgotPasswordResponseDTO,
  ResendVerifyEmailResponseDTO,
  ResetPasswordDTO,
  ResetPasswordResponseDTO,
  SignInDTO,
  SignInResponseDTO,
  SignUpDTO,
  SignUpResponseDTO,
  TokenDTO,
  VerifyEmailResponseDTO,
} from './auth.dto';
import { AuthService } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService<Env>,
  ) {}

  @Post('signup')
  @ApiResponse({
    status: HttpStatus.CREATED,
    type: SignUpResponseDTO,
    description: 'Cria um novo usuário e envia email de verificação',
  })
  async signUp(@Body() data: SignUpDTO) {
    return await this.authService.signup(data);
  }

  @Post('signin')
  @ApiResponse({
    status: HttpStatus.OK,
    type: SignInResponseDTO,
    description: 'Autentica o usuário e retorna o token JWT',
  })
  async signIn(@Body() data: SignInDTO) {
    return await this.authService.signin(data);
  }

  @Get('verify-email')
  @ApiResponse(VerifyEmailResponseDTO)
  async verifyEmail(@Query() query: TokenDTO, @Res() response: Response) {
    const emailStatus = await this.authService.verifyEmail(query.token);

    const frontendUrl = this.configService.getOrThrow<string>('FRONTEND_URL');

    const redirectUrl = `${frontendUrl}/verification/email?status=${emailStatus}`;

    return response.redirect(HttpStatus.SEE_OTHER, redirectUrl);
  }

  @Post('resend-verification-email')
  @ApiResponse({
    status: HttpStatus.ACCEPTED,
    type: ResendVerifyEmailResponseDTO,
    description: 'Reenvia o email de verificação para o usuário',
  })
  async resendVerificationEmail(@Body() body: EmailDTO) {
    return this.authService.resendVerificationEmail(body.email);
  }

  @Post('forgot-password')
  @ApiResponse({
    status: HttpStatus.ACCEPTED,
    type: ForgotPasswordResponseDTO,
    description: 'Envia um link de redefinição de senha se o email estiver cadastrado',
  })
  async forgotPassword(@Body() body: ForgotPasswordDTO) {
    return this.authService.forgotPassword(body.email);
  }

  @Post('reset-password')
  @ApiResponse({
    status: HttpStatus.OK,
    type: ResetPasswordResponseDTO,
    description: 'Redefine a senha do usuário usando um token válido',
  })
  async resetPassword(@Body() body: ResetPasswordDTO) {
    return this.authService.resetPassword(body.token, body.password);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  @ApiResponse({ status: HttpStatus.OK, type: UserResponseDTO, description: 'Retorna os dados do usuário autenticado' })
  async me(@CurrentUser() user: TokenPayload): Promise<UserResponseDTO> {
    return this.authService.me(user.id);
  }
}
