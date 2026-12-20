const {withAppBuildGradle,withXcodeProject}=require('expo/config-plugins');

module.exports = function withGruntzStudio(config) {
  config=withAppBuildGradle(config,mod=>{
    if (!mod.modResults.contents.includes('// GruntzStudio')) {
      mod.modResults.contents += `
// GruntzStudio — keep Next's _next assets; exclude only build control files.
android {
    sourceSets.main.assets.srcDir(rootProject.file("../studio/native"))
    androidResources {
        ignoreAssetsPattern = "!.svn:!.git:!.ds_store:!*.scc:.*:!CVS:!thumbs.db:!picasa.ini:!*~"
    }
}
`;
    }
    return mod;
  });
  return withXcodeProject(config,mod=>{
    const project = mod.modResults;
    const name='Copy Gruntz Studio';
    const phases=Object.values(project.hash.project.objects.PBXShellScriptBuildPhase || {});
    if (!phases.some(p=>typeof p==='object' && p.name?.includes(name))) {
      const shellScript='set -eu\nSRC="$PROJECT_DIR/../studio/native/GruntzStudio"\ntest -s "$SRC/index.html"\nditto "$SRC" "$TARGET_BUILD_DIR/$UNLOCALIZED_RESOURCES_FOLDER_PATH/GruntzStudio"';
      project.addBuildPhase([], 'PBXShellScriptBuildPhase', name,project.getFirstTarget().uuid,{
        shellPath:'/bin/sh',shellScript,
      });
    }
    return mod;
  });
};
