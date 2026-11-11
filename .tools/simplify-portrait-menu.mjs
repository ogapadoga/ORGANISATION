import {writeFile,readFile,mkdir} from 'node:fs/promises';
await writeFile('src/features/workspace/PortraitActionsMenu.tsx',`import { ActionsMenu, type MenuAction, type MenuPosition } from "../../components/ActionsMenu";
import type { Portrait } from "../../types/domain";
import type { useFolderActions } from "../../state/useFolderActions";

interface Props {
  portrait: Portrait;
  position?: MenuPosition;
  busy: boolean;
  folder: ReturnType<typeof useFolderActions>;
  onClose: () => void;
  onTag: (portrait: Portrait) => void;
  onDelete: (portrait: Portrait) => void;
}

export function PortraitActionsMenu({portrait,position,busy,folder,onClose,onTag,onDelete}:Props) {
  const actions:MenuAction[]=[
    {label:"Link Folder",disabled:busy,run:()=>{void folder.relink(portrait);}},
    {label:"Delete",disabled:busy,danger:true,run:()=>onDelete(portrait)},
    {label:"Tags",disabled:busy,run:()=>onTag(portrait)},
  ];
  return <ActionsMenu name={portrait.displayName} actions={actions} position={position} onClose={onClose} includeFitScreen={false}/>;
}
`);
await writeFile('src/features/workspace/PortraitActionsMenu.test.tsx',`import {fireEvent,render,screen} from "@testing-library/react";
import {expect,it,vi} from "vitest";
import type {ComponentProps} from "react";
import {PortraitActionsMenu} from "./PortraitActionsMenu";
import {makeFixtures} from "../../services/fixtures";
import {FitScreenContext} from "../portrait-size/FitScreenContext";
function props():ComponentProps<typeof PortraitActionsMenu>{return {
  portrait:makeFixtures(1)[0],busy:false,onClose:vi.fn(),onTag:vi.fn(),onDelete:vi.fn(),
  folder:{open:vi.fn(async()=>{}),relink:vi.fn(async()=>{}),copy:vi.fn(async()=>{}),refresh:vi.fn(async()=>{})},
};}
it("shows exactly Link Folder, Delete and Tags even with the inherited Fit on Screen action",()=>{
  const config=props();const {rerender}=render(<FitScreenContext.Provider value={vi.fn()}><PortraitActionsMenu {...config}/></FitScreenContext.Provider>);
  expect(screen.getAllByRole("menuitem").map(item=>item.textContent)).toEqual(["Link Folder","Delete","Tags"]);
  rerender(<PortraitActionsMenu {...config} portrait={{...config.portrait,linkedFolderPath:"D:\\\\Pictures"}}/>);
  expect(screen.getAllByRole("menuitem").map(item=>item.textContent)).toEqual(["Link Folder","Delete","Tags"]);
});
it("routes all three actions to the clicked portrait and closes the menu",()=>{
  const config=props();render(<PortraitActionsMenu {...config}/>);
  fireEvent.click(screen.getByRole("menuitem",{name:"Link Folder"}));expect(config.folder.relink).toHaveBeenCalledWith(config.portrait);
  fireEvent.click(screen.getByRole("menuitem",{name:"Delete"}));expect(config.onDelete).toHaveBeenCalledWith(config.portrait);
  fireEvent.click(screen.getByRole("menuitem",{name:"Tags"}));expect(config.onTag).toHaveBeenCalledWith(config.portrait);
  expect(config.onClose).toHaveBeenCalledTimes(3);
});
it("disables all three actions while the workspace is busy",()=>{
  render(<PortraitActionsMenu {...props()} busy/>);for(const item of screen.getAllByRole("menuitem"))expect(item).toBeDisabled();
});
`);
for(const path of ['package.json','package-lock.json','src-tauri/tauri.conf.json']){const data=JSON.parse(await readFile(path,'utf8'));data.version='0.3.2';if(data.packages)data.packages[''].version='0.3.2';await writeFile(path,JSON.stringify(data,null,2)+'\n');}
const cargo='src-tauri/Cargo.toml';await writeFile(cargo,(await readFile(cargo,'utf8')).replace('version = "0.3.1"','version = "0.3.2"'));
const verify='scripts/verify-v2.mjs';await writeFile(verify,(await readFile(verify,'utf8')).replace("identity.version,'0.3.1'","identity.version,'0.3.2'"));
await mkdir('evidence/portrait-menu',{recursive:true});
