import {QueryClient,useQuery} from '@tanstack/react-query';
import type {CatalogSnapshot} from '../catalog/contracts';
import {currentCatalogSnapshot} from '../catalog/service.mjs';
import bundledMenuDirectory from '../catalog/data/starbucks-menu-directory.json' with {type:'json'};
import type {MenuDirectory} from '../catalog/menu-directory-contracts';
import {catalogQueryOptions} from './catalog-cache.mjs';
export const catalogQueryClient=new QueryClient();
export function useCatalog(){return useQuery<CatalogSnapshot,Error>({...catalogQueryOptions(),initialData:currentCatalogSnapshot as CatalogSnapshot,initialDataUpdatedAt:Date.parse(currentCatalogSnapshot.provenance.fetchedAt)});}

import {menuDirectoryQueryOptions} from './menu-directory-cache.mjs';
export function useMenuDirectory(){return useQuery<MenuDirectory,Error>({...menuDirectoryQueryOptions(),initialData:bundledMenuDirectory as MenuDirectory,initialDataUpdatedAt:Date.parse(bundledMenuDirectory.provenance.fetchedAt)});}
