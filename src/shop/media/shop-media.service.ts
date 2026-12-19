import { BadRequestException, Injectable, InternalServerErrorException } from '@nestjs/common';
import { v2 as cloudinary, UploadApiResponse } from 'cloudinary';
// Reuse existing Cloudinary configuration (configures the SDK as a side-effect).
import '../../product-details/config/cloudinary.config';

export interface ShopMediaUploadResult {
  url: string;
  publicId: string;
  width: number;
  height: number;
  format: string;
  bytes: number;
}

@Injectable()
export class ShopMediaService {
  async upload(
    file: Express.Multer.File,
    productId?: string,
    colorKey?: string,
  ): Promise<ShopMediaUploadResult> {
    if (!file) throw new BadRequestException('No file uploaded');
    if (!file.buffer) {
      // If buffer is not present, most likely the controller used disk/cloudinary storage.
      throw new BadRequestException('File buffer is required for shop media upload');
    }

    const folderParts = ['shop', 'products'];
    if (productId) folderParts.push(productId);
    if (colorKey) folderParts.push(colorKey);
    const folder = folderParts.join('/');

    try {
      const result = await new Promise<UploadApiResponse>((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            folder,
            resource_type: 'image',
            allowed_formats: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'svg'],
            format: 'webp',
          },
          (err, res) => {
            if (err || !res) return reject(err ?? new Error('Upload failed'));
            resolve(res);
          },
        );
        stream.end(file.buffer);
      });

      return {
        url: result.secure_url,
        publicId: result.public_id,
        width: result.width,
        height: result.height,
        format: result.format,
        bytes: result.bytes,
      };
    } catch (err: any) {
      throw new InternalServerErrorException(
        `Cloudinary upload failed: ${err?.message ?? 'unknown error'}`,
      );
    }
  }

  async delete(publicId: string): Promise<{ success: boolean; result: string }> {
    if (!publicId) throw new BadRequestException('publicId is required');
    try {
      const res = await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
      return { success: res.result === 'ok' || res.result === 'not found', result: res.result };
    } catch (err: any) {
      throw new InternalServerErrorException(
        `Cloudinary delete failed: ${err?.message ?? 'unknown error'}`,
      );
    }
  }
}
