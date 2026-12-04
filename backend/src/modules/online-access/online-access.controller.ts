import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { IsNotEmpty, IsString, MaxLength } from "class-validator";
import type { IncomingMessage, ServerResponse } from "node:http";

import { AllowOnlineGuest } from "./online-access.guard";
import {
  OnlineAccessService,
  onlineSessionCookie,
} from "./online-access.service";

class LoginDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  username!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(512)
  password!: string;
}

@Controller("api/auth")
export class OnlineAccessController {
  constructor(private readonly access: OnlineAccessService) {}

  @Get("session")
  @Header("Cache-Control", "no-store")
  @AllowOnlineGuest("auth")
  status(@Req() request: IncomingMessage) {
    return this.access.status(request.headers.cookie);
  }

  @Post("login")
  @HttpCode(200)
  @AllowOnlineGuest("auth")
  async login(
    @Body() dto: LoginDto,
    @Req() request: IncomingMessage,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    const { token, csrfToken } = await this.access.login(
      dto.username,
      dto.password,
      request,
    );
    response.setHeader("Set-Cookie", onlineSessionCookie(token));
    return { required: true, authenticated: true, csrfToken };
  }

  @Post("logout")
  @HttpCode(204)
  logout(
    @Req() request: IncomingMessage,
    @Res({ passthrough: true }) response: ServerResponse,
  ) {
    this.access.logout(request.headers.cookie);
    response.setHeader("Set-Cookie", onlineSessionCookie());
  }
}
