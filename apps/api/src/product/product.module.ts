import { Module } from '@nestjs/common';
import { PostcodeService } from './postcodes.js';
import { ProductConfig } from './config.js';
import { AuthController, AuthService, UsersController } from './auth.js';
import { AddressAccessService, AddressesController, AddressesService } from './addresses.js';
import { SharesController, SharesService } from './shares.js';
import { ReportsController, ReportsService } from './reports.js';
import { TracesController, TracesService } from './traces.js';
import { NavigationService, ProvidersController, ProvidersService } from './providers.js';
import { SpatialRepository } from './spatial.js';
import { MediaController, MediaService } from './media.js';

@Module({
  controllers: [AuthController, UsersController, AddressesController, SharesController, ReportsController, TracesController, ProvidersController, MediaController],
  providers: [ProductConfig, AuthService, AddressAccessService, AddressesService, SharesService, ReportsService, TracesService, SpatialRepository, ProvidersService, NavigationService, MediaService, PostcodeService],
  exports: [ProductConfig, MediaService],
})
export class ProductModule {}
