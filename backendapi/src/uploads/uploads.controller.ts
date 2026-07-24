import {
  Controller,
  Post,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  Req,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import { extname } from 'path';
import { randomBytes } from 'crypto';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { UploadsService } from './uploads.service';

interface AuthRequest {
  user: { id: string };
}

@ApiTags('Uploads')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('uploads')
export class UploadsController {
  constructor(private readonly uploadsService: UploadsService) {}

  @Post('chat-image')
  @ApiOperation({ summary: 'Upload chat image attachment' })
  @UseInterceptors(FileInterceptor('file'))
  async uploadChatImage(
    @UploadedFile() file: Express.Multer.File,
    @Req() _req: AuthRequest,
  ) {
    if (!file) {
      throw new BadRequestException('File is required');
    }

    // Route through StorageService so files go to S3/CDN when configured
    const result = await this.uploadsService.uploadFile(file, 'chat');

    return {
      url: result.url,
      filename: result.key,
      originalName: file.originalname,
      size: file.size,
      mimetype: file.mimetype,
    };
  }

  @Post('profile-image')
  @ApiOperation({ summary: 'Upload profile image' })
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: './uploads/profile',
        filename: (req, file, cb) => {
          const ext = extname(file.originalname);
          const uniqueSuffix = randomBytes(16).toString('hex');
          cb(null, `${uniqueSuffix}${ext}`);
        },
      }),
    }),
  )
  uploadProfileImage(
    @UploadedFile() file: Express.Multer.File,
    @Req() _req: AuthRequest,
  ) {
    if (!file) {
      throw new BadRequestException('File is required');
    }
    const url = this.uploadsService.getFileUrl(`profile/${file.filename}`);
    return {
      url,
      filename: file.filename,
      originalName: file.originalname,
      size: file.size,
      mimetype: file.mimetype,
    };
  }
}
